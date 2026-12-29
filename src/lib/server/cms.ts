import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { gost256A, gost256B, gost256C, gost256D, gost512A, gost512B, gost512C } from "@li0ard/gost/gost3410.js";
import { streebog256, streebog512 } from "@li0ard/gost/streebog.js";
import { fail, HttpError } from "./api";

// Минимальный разбор DER/BER для структуры CMS SignedData (RFC 5652).
type Node = { tag: number; body: Buffer; raw: Buffer; children: Node[] };

function parse(buf: Buffer, pos = 0, depth = 0): { node: Node; end: number } {
  if (depth > 40 || pos + 2 > buf.length) throw new Error("bad asn1");
  const tag = buf[pos];
  let p = pos + 1;
  let len = buf[p++];
  const children: Node[] = [];
  if (len === 0x80) {
    const start = p;
    while (!(buf[p] === 0 && buf[p + 1] === 0)) {
      const c = parse(buf, p, depth + 1);
      children.push(c.node);
      p = c.end;
    }
    return { node: { tag, body: buf.subarray(start, p), raw: buf.subarray(pos, p + 2), children }, end: p + 2 };
  }
  if (len & 0x80) {
    let n = len & 0x7f;
    len = 0;
    while (n--) len = len * 256 + buf[p++];
  }
  const end = p + len;
  if (end > buf.length) throw new Error("bad asn1 length");
  if (tag & 0x20) {
    let q = p;
    while (q < end) {
      const c = parse(buf, q, depth + 1);
      children.push(c.node);
      q = c.end;
    }
  }
  return { node: { tag, body: buf.subarray(p, end), raw: buf.subarray(pos, end), children }, end };
}

function oid(b: Buffer) {
  const out: number[] = [];
  let v = 0;
  for (const byte of b) {
    v = v * 128 + (byte & 0x7f);
    if (!(byte & 0x80)) {
      if (!out.length) {
        const first = Math.min(2, Math.floor(v / 40));
        out.push(first, v - first * 40);
      } else out.push(v);
      v = 0;
    }
  }
  return out.join(".");
}

const HASHES: Record<string, (d: Uint8Array) => Uint8Array> = {
  "1.2.643.7.1.1.2.2": streebog256,
  "1.2.643.7.1.1.2.3": streebog512,
};

// Наборы параметров эллиптических кривых (RFC 9215, RFC 4357). Тестовые наборы намеренно не принимаются.
export const CURVES: Record<string, typeof gost256A> = {
  "1.2.643.7.1.2.1.1.1": gost256A,
  "1.2.643.7.1.2.1.1.2": gost256B,
  "1.2.643.7.1.2.1.1.3": gost256C,
  "1.2.643.7.1.2.1.1.4": gost256D,
  "1.2.643.2.2.35.1": gost256B,
  "1.2.643.2.2.35.2": gost256C,
  "1.2.643.2.2.35.3": gost256D,
  "1.2.643.2.2.36.0": gost256B,
  "1.2.643.2.2.36.1": gost256D,
  "1.2.643.7.1.2.1.2.1": gost512A,
  "1.2.643.7.1.2.1.2.2": gost512B,
  "1.2.643.7.1.2.1.2.3": gost512C,
};

const reversed = (b: Uint8Array) => Buffer.from(b).reverse();

/** Проверка ГОСТ Р 34.10-2012 в кодировке X.509/CMS: ключ x‖y (little-endian), подпись s‖r (big-endian). */
export function verifyGost(certDer: Buffer, message: Buffer, signature: Buffer, curves = CURVES) {
  const tbs = parse(certDer).node.children[0].children;
  const spki = tbs[tbs[0].tag === 0xa0 ? 6 : 5];
  const curve = curves[oid(spki.children[0].children[1].children[0].body)];
  if (!curve) fail("Неподдерживаемый алгоритм или параметры ключа сертификата");
  const key = parse(spki.children[1].body.subarray(1)).node.body;
  const half = key.length / 2;
  const hash = half === 32 ? streebog256 : streebog512;
  if (signature.length !== key.length) return false;
  const publicKey = Buffer.concat([reversed(key.subarray(0, half)), reversed(key.subarray(half))]);
  const rs = Buffer.concat([signature.subarray(half), signature.subarray(0, half)]);
  try {
    return curve!.verify(publicKey, reversed(hash(message)), rs);
  } catch {
    return false;
  }
}

/** Проверка выпуска сертификата удостоверяющим центром из файла TRUSTED_CA_FILE (PEM). */
function issuedByTrustedCa(certDer: Buffer) {
  const file = process.env.TRUSTED_CA_FILE;
  if (!file) return false;
  const [tbs, , bits] = parse(certDer).node.children;
  const pems = readFileSync(file, "utf8").match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
  const ok = pems.some((pem) => {
    const ca = new X509Certificate(pem);
    const now = Date.now();
    return now >= Date.parse(ca.validFrom) && now <= Date.parse(ca.validTo) && verifyGost(ca.raw, tbs.raw, bits.body.subarray(1));
  });
  if (!ok) fail("Сертификат выдан не доверенным удостоверяющим центром");
  return true;
}

export const gostDigest = (data: Buffer) => Buffer.from(streebog256(data)).toString("hex");

const dn = (s: string) => s.split("\n").join(", ");

/**
 * Проверяет отсоединённую CMS-подпись по ГОСТ Р 34.10-2012: messageDigest соответствует переданным данным,
 * ЭЦП подписанных атрибутов верна для ключа из вложенного сертификата, сертификат действует и
 * (если задан TRUSTED_CA_FILE) выдан доверенным УЦ. Отзыв сертификата не проверяется.
 */
export function inspectSignature(signatureB64: string, data: Buffer) {
  try {
    const der = Buffer.from(signatureB64.replace(/\s/g, ""), "base64");
    const root = parse(der).node;
    if (oid(root.children[0].body) !== "1.2.840.113549.1.7.2") fail("Файл подписи не является CMS SignedData");
    const signed = root.children[1].children[0];
    const encap = signed.children[2];
    if (encap.children.length > 1) fail("Ожидается отсоединённая подпись");
    const certs = signed.children.find((c, i) => i > 2 && c.tag === 0xa0)?.children ?? [];
    const signerInfos = signed.children[signed.children.length - 1].children;
    if (signerInfos.length !== 1) fail("Ожидается ровно один подписант");
    const si = signerInfos[0].children;
    const digestOid = oid(si[2].children[0].body);
    const hash = HASHES[digestOid];
    if (!hash) fail("Подпись должна быть выполнена по ГОСТ Р 34.10-2012 (хеш ГОСТ Р 34.11-2012)");
    const attrs = si.find((c) => c.tag === 0xa0);
    const md = attrs?.children.find((a) => oid(a.children[0].body) === "1.2.840.113549.1.9.4");
    if (!md) fail("В подписи отсутствует атрибут messageDigest");
    if (!Buffer.from(hash(data)).equals(md!.children[1].children[0].body))
      fail("Подпись не соответствует содержимому документа. Обновите карточку и подпишите заново.");

    const sidSerial = si[1].tag === 0x30 ? si[1].children[1].body.toString("hex").replace(/^0+/, "").toUpperCase() : "";
    const parsed = certs.map((c) => new X509Certificate(c.raw));
    const cert = parsed.find((c) => c.serialNumber.replace(/^0+/, "") === sidSerial) ?? (parsed.length === 1 ? parsed[0] : undefined);
    if (!cert) fail("В подпись не включён сертификат подписанта");
    const now = Date.now();
    if (now < Date.parse(cert!.validFrom) || now > Date.parse(cert!.validTo)) fail("Срок действия сертификата истёк или ещё не наступил");
    // Подписываются атрибуты в DER-кодировке SET OF (тег 0x31 вместо неявного [0]), RFC 5652 §5.4.
    const signedAttrs = Buffer.from(attrs!.raw);
    signedAttrs[0] = 0x31;
    const value = si[si.findIndex((c) => c === attrs) + 2].body;
    if (!verifyGost(cert!.raw, signedAttrs, value)) fail("Электронная подпись неверна");
    const trusted = issuedByTrustedCa(cert!.raw);
    return {
      trusted,
      digest: Buffer.from(hash(data)).toString("hex"),
      certSubject: dn(cert!.subject),
      certIssuer: dn(cert!.issuer),
      certSerial: cert!.serialNumber,
      thumbprint: cert!.fingerprint.replace(/:/g, ""),
      validFrom: new Date(cert!.validFrom).toISOString(),
      validTo: new Date(cert!.validTo).toISOString(),
    };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    console.error("CMS parse error", e);
    return fail("Не удалось разобрать файл подписи");
  }
}
