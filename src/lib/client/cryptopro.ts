"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
/* Работа с КриптоПро ЭЦП Browser plug-in через официальный cadesplugin_api.js (лежит в /public/vendor). */

type Plugin = any;
declare global {
  interface Window {
    cadesplugin?: any;
  }
}

export type Cert = { thumbprint: string; owner: string; issuer: string; validTo: string; expired: boolean };

let loading: Promise<{ api: Plugin }> | null = null;

// cadesplugin сам является Promise, поэтому возвращаем его в обёртке, чтобы await не «развернул» объект.
function load() {
  loading ??= new Promise<{ api: Plugin }>((resolve, reject) => {
    const failed = () => reject(new Error("Плагин КриптоПро ЭЦП не обнаружен. Установите КриптоПро CSP, плагин и расширение браузера, затем обновите страницу."));
    const timer = setTimeout(failed, 25000);
    const wait = () => {
      const api = window.cadesplugin;
      if (!api) return failed();
      Promise.resolve(api).then(
        () => (clearTimeout(timer), resolve({ api })),
        () => (clearTimeout(timer), failed()),
      );
    };
    if (window.cadesplugin) return wait();
    const s = document.createElement("script");
    s.src = "/vendor/cadesplugin_api.js";
    s.onload = wait;
    s.onerror = failed;
    document.body.appendChild(s);
  }).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

export function cryptoError(e: unknown) {
  const text = window.cadesplugin?.getLastError?.(e);
  return String(text || (e as Error)?.message || e);
}

const cn = (dn: string) => /(?:^|,\s*)CN=("(?:[^"]|"")*"|[^,]*)/.exec(dn)?.[1]?.replace(/^"|"$/g, "").replace(/""/g, '"') ?? dn;

async function withStore<T>(run: (api: Plugin, certs: any) => Promise<T>) {
  const { api } = await load();
  const store = await api.CreateObjectAsync("CAdESCOM.Store");
  await store.Open(api.CAPICOM_CURRENT_USER_STORE, api.CAPICOM_MY_STORE, api.CAPICOM_STORE_OPEN_MAXIMUM_ALLOWED);
  try {
    return await run(api, await store.Certificates);
  } finally {
    await store.Close();
  }
}

export async function pluginInfo() {
  const { api } = await load();
  const about = await api.CreateObjectAsync("CAdESCOM.About");
  const version = await about.PluginVersion;
  let csp = "не определена";
  try {
    const v = await about.CSPVersion("", 80);
    csp = `${await v.MajorVersion}.${await v.MinorVersion}.${await v.BuildVersion}`;
  } catch {}
  return { plugin: String(await version.toString()), csp };
}

export function listCertificates(): Promise<Cert[]> {
  return withStore(async (_api, certs) => {
    const result: Cert[] = [];
    const count = await certs.Count;
    for (let i = 1; i <= count; i++) {
      const c = await certs.Item(i);
      if (!(await c.HasPrivateKey())) continue;
      const validTo = String(await c.ValidToDate);
      result.push({
        thumbprint: String(await c.Thumbprint),
        owner: cn(String(await c.SubjectName)),
        issuer: cn(String(await c.IssuerName)),
        validTo,
        expired: Date.parse(validTo) < Date.now(),
      });
    }
    return result;
  });
}

/** Отсоединённая подпись CAdES-BES над двоичными данными (передаются в base64). */
export function signDetached(thumbprint: string, dataBase64: string): Promise<string> {
  return withStore(async (api, certs) => {
    const found = await certs.Find(api.CAPICOM_CERTIFICATE_FIND_SHA1_HASH, thumbprint);
    if (!(await found.Count)) throw new Error("Сертификат не найден в хранилище");
    const signer = await api.CreateObjectAsync("CAdESCOM.CPSigner");
    await signer.propset_Certificate(await found.Item(1));
    await signer.propset_CheckCertificate(true);
    const data = await api.CreateObjectAsync("CAdESCOM.CadesSignedData");
    await data.propset_ContentEncoding(api.CADESCOM_BASE64_TO_BINARY);
    await data.propset_Content(dataBase64);
    return String(await data.SignCades(signer, api.CADESCOM_CADES_BES, true));
  });
}

/** Криптографическая проверка подписи средствами КриптоПро на компьютере пользователя. */
export async function verifyDetached(signature: string, dataBase64: string) {
  const { api } = await load();
  const data = await api.CreateObjectAsync("CAdESCOM.CadesSignedData");
  await data.propset_ContentEncoding(api.CADESCOM_BASE64_TO_BINARY);
  await data.propset_Content(dataBase64);
  await data.VerifyCades(signature, api.CADESCOM_CADES_BES, true);
}
