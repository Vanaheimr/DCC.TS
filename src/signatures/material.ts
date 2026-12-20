/*
 * Copyright (c) 2026 GraphDefined GmbH <achim.friedland@graphdefined.com>
 * This file is part of Digital Calibration Certificate (DCC) <https://github.com/Vanaheimr/DCC.TS>
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { ed25519 } from '@noble/curves/ed25519.js';
import { ed448 } from '@noble/curves/ed448.js';
import { p256, p384, p521 } from '@noble/curves/nist.js';
import { brainpoolP256r1, brainpoolP384r1 } from '@noble/curves/misc.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { shake128_32, shake256, shake256_64 } from '@noble/hashes/sha3.js';
import { ml_dsa44, ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import * as slh from '@noble/post-quantum/slh-dsa.js';
import { type CompositeMLDsaAlgorithm, type DCCSignatureAlgorithm, type HashMLDsaAlgorithm, type HashSlhDsaAlgorithm,
    digest, family, prehashArc, isComposite } from './profiles.js';
import { type Bytes, concat, der, integer, oid, pkcs8, Reader, requireValid, seq, spki, unwrap } from './der.js';

export const DCCCryptoProvider = Object.freeze({
    Auto:'auto', WebCrypto:'webcrypto', Noble:'noble',
} as const);
export type DCCCryptoProvider = typeof DCCCryptoProvider[keyof typeof DCCCryptoProvider];

export interface Material {
    publicKey: Uint8Array;
    secret?: Uint8Array | undefined;
    sign(data:Bytes,context:Bytes): Uint8Array | Promise<Uint8Array>;
    verify(data:Bytes,sig:Bytes,context:Bytes): boolean | Promise<boolean>;
    destroy?(): void;
}
export interface Input { publicKey?: Uint8Array; secret?: Uint8Array }
export interface CryptoKeyPair { publicKey:CryptoKey; privateKey:CryptoKey }

const registry: Record<CompositeMLDsaAlgorithm, [number,string]> = {
    'mldsa44-rsa2048-pss-sha256': [37, 'MLDSA44-RSA2048-PSS-SHA256'],
    'mldsa44-rsa2048-pkcs15-sha256': [38, 'MLDSA44-RSA2048-PKCS15-SHA256'],
    'mldsa44-ed25519-sha512': [39, 'MLDSA44-Ed25519-SHA512'],
    'mldsa44-ecdsa-p256-sha256': [40, 'MLDSA44-ECDSA-P256-SHA256'],
    'mldsa65-rsa3072-pss-sha512': [41, 'MLDSA65-RSA3072-PSS-SHA512'],
    'mldsa65-rsa3072-pkcs15-sha512': [42, 'MLDSA65-RSA3072-PKCS15-SHA512'],
    'mldsa65-rsa4096-pss-sha512': [43, 'MLDSA65-RSA4096-PSS-SHA512'],
    'mldsa65-rsa4096-pkcs15-sha512': [44, 'MLDSA65-RSA4096-PKCS15-SHA512'],
    'mldsa65-ecdsa-p256-sha512': [45, 'MLDSA65-ECDSA-P256-SHA512'],
    'mldsa65-ecdsa-p384-sha512': [46, 'MLDSA65-ECDSA-P384-SHA512'],
    'mldsa65-ecdsa-brainpoolp256r1-sha512': [47, 'MLDSA65-ECDSA-BP256-SHA512'],
    'mldsa65-ed25519-sha512': [48, 'MLDSA65-Ed25519-SHA512'],
    'mldsa87-ecdsa-p384-sha512': [49, 'MLDSA87-ECDSA-P384-SHA512'],
    'mldsa87-ecdsa-brainpoolp384r1-sha512': [50, 'MLDSA87-ECDSA-BP384-SHA512'],
    'mldsa87-ed448-shake256': [51, 'MLDSA87-Ed448-SHAKE256'],
    'mldsa87-rsa3072-pss-sha512': [52, 'MLDSA87-RSA3072-PSS-SHA512'],
    'mldsa87-rsa4096-pss-sha512': [53, 'MLDSA87-RSA4096-PSS-SHA512'],
    'mldsa87-ecdsa-p521-sha512': [54, 'MLDSA87-ECDSA-P521-SHA512'],
};
const ml = { 'ml-dsa-44':ml_dsa44, 'ml-dsa-65':ml_dsa65, 'ml-dsa-87':ml_dsa87 } as const;
const hashML = {
    'hash-ml-dsa-44-with-sha512': ml_dsa44.prehash(sha512),
    'hash-ml-dsa-65-with-sha512': ml_dsa65.prehash(sha512),
    'hash-ml-dsa-87-with-sha512': ml_dsa87.prehash(sha512),
} satisfies Record<HashMLDsaAlgorithm, unknown>;
const hashSigners = {
    'slh-dsa-sha2-128s':slh.slh_dsa_sha2_128s,
    'slh-dsa-sha2-128f':slh.slh_dsa_sha2_128f,
    'slh-dsa-sha2-192s':slh.slh_dsa_sha2_192s,
    'slh-dsa-sha2-192f':slh.slh_dsa_sha2_192f,
    'slh-dsa-sha2-256s':slh.slh_dsa_sha2_256s,
    'slh-dsa-sha2-256f':slh.slh_dsa_sha2_256f,
    'slh-dsa-shake-128s':slh.slh_dsa_shake_128s,
    'slh-dsa-shake-128f':slh.slh_dsa_shake_128f,
    'slh-dsa-shake-192s':slh.slh_dsa_shake_192s,
    'slh-dsa-shake-192f':slh.slh_dsa_shake_192f,
    'slh-dsa-shake-256s':slh.slh_dsa_shake_256s,
    'slh-dsa-shake-256f':slh.slh_dsa_shake_256f,
} as const;
// The provider consumes the original message and context. SHAKE uses 32 or 64 output bytes.
const prehashed = {
    'hash-slh-dsa-sha2-128s-with-sha256': slh.slh_dsa_sha2_128s.prehash(sha256),
    'hash-slh-dsa-sha2-128f-with-sha256': slh.slh_dsa_sha2_128f.prehash(sha256),
    'hash-slh-dsa-sha2-192s-with-sha512': slh.slh_dsa_sha2_192s.prehash(sha512),
    'hash-slh-dsa-sha2-192f-with-sha512': slh.slh_dsa_sha2_192f.prehash(sha512),
    'hash-slh-dsa-sha2-256s-with-sha512': slh.slh_dsa_sha2_256s.prehash(sha512),
    'hash-slh-dsa-sha2-256f-with-sha512': slh.slh_dsa_sha2_256f.prehash(sha512),
    'hash-slh-dsa-shake-128s-with-shake128': slh.slh_dsa_shake_128s.prehash(shake128_32),
    'hash-slh-dsa-shake-128f-with-shake128': slh.slh_dsa_shake_128f.prehash(shake128_32),
    'hash-slh-dsa-shake-192s-with-shake256': slh.slh_dsa_shake_192s.prehash(shake256_64),
    'hash-slh-dsa-shake-192f-with-shake256': slh.slh_dsa_shake_192f.prehash(shake256_64),
    'hash-slh-dsa-shake-256s-with-shake256': slh.slh_dsa_shake_256s.prehash(shake256_64),
    'hash-slh-dsa-shake-256f-with-shake256': slh.slh_dsa_shake_256f.prehash(shake256_64),
} satisfies Record<HashSlhDsaAlgorithm, unknown>;
const quantumSigners = { ...ml, ...hashML, ...hashSigners, ...prehashed };
const curves = {
    p256:[p256,'2a8648ce3d030107',32], p384:[p384,'2b81040022',48], p521:[p521,'2b81040023',66],
    brainpoolp256r1:[brainpoolP256r1,'2b2403030208010107',32],
    brainpoolp384r1:[brainpoolP384r1,'2b240303020801010b',48],
} as const;
const rsaId = seq(oid('2a864886f70d010101'),der(5));
type Algorithm = DCCSignatureAlgorithm;

export function identifier(id:Algorithm): Bytes {
    if (isComposite(id)) return seq(oid('2b060105050706' + registry[id][0].toString(16)));
    if (id === 'p256' || id === 'p384' || id === 'p521') return seq(oid('2a8648ce3d0201'),oid(curves[id][1]));
    if (id === 'ed25519' || id === 'ed448') return seq(oid(id === 'ed25519' ? '2b6570' : '2b6571'));
    if (family(id) === 'pq') {
        const arc = prehashArc(id);
        if (arc !== undefined) return seq(oid('6086480165030403' + arc.toString(16)));
        const index = [...Object.keys(ml),...Object.keys(hashSigners)].indexOf(id);
        requireValid(index >= 0);
        return seq(oid('60864801650304' + '03' + (17 + index).toString(16)));
    }
    return rsaId;
}

function readValue(raw: Uint8Array, tag:number): Uint8Array {
    const reader = new Reader(raw);
    const value = reader.take(tag);
    reader.end();
    return value;
}

function quantum(id:keyof typeof quantumSigners, input:Input): Material {
    const scheme = quantumSigners[id];
    const seeded = Object.hasOwn(ml,id) || Object.hasOwn(hashML,id);
    let sk: Uint8Array | undefined;
    let secret: Uint8Array | undefined;
    let pub = input.publicKey;
    if (!pub) {
        if (seeded) {
            secret = input.secret ?? crypto.getRandomValues(new Uint8Array(32));
            requireValid(secret.length === 32);
            const pair = scheme.keygen(secret);
            sk = pair.secretKey;
            pub = pair.publicKey;
        } else {
            secret = input.secret ?? scheme.keygen().secretKey;
            requireValid(secret.length === scheme.lengths.secretKey);
            sk = secret;
            pub = scheme.getPublicKey(sk);
        }
    }
    const publicKey = pub;
    requireValid(publicKey.length === scheme.lengths.publicKey);
    return {
        publicKey,secret,
        sign(data,context): Uint8Array {
            requireValid(sk,'Private key required');
            return scheme.sign(data,sk,{context});
        },
        verify(data,sig,context): boolean {
            if (context.length > 255 || sig.length !== scheme.lengths.signature) return false;
            return scheme.verify(sig,data,publicKey,{context});
        },
        destroy(): void { sk?.fill(0); secret?.fill(0); },
    };
}

function ed(id:'ed25519'|'ed448', input:Input): Material {
    const curve = id === 'ed25519' ? ed25519 : ed448;
    const secret = input.publicKey ? undefined : input.secret ?? curve.utils.randomSecretKey();
    const publicKey = secret ? curve.getPublicKey(secret) : input.publicKey;
    requireValid(publicKey?.length === (id === 'ed25519' ? 32 : 57));
    const point = curve.Point.fromBytes(publicKey,false);
    requireValid(!point.isSmallOrder() && point.isTorsionFree());
    return {
        publicKey,secret,
        sign(data): Uint8Array { requireValid(secret,'Private key required'); return curve.sign(data,secret); },
        verify(data,sig): boolean { return curve.verify(sig,data,publicKey,{zip215:false}); },
    };
}

function ec(name:keyof typeof curves, input:Input, composite:boolean): Material {
    const [curve,curveOid,width] = curves[name];
    const params = der(160,oid(curveOid));
    let scalar: Uint8Array | undefined;
    if (input.secret) {
        const r = Reader.sequence(input.secret);
        r.expect(integer(1));
        scalar = r.take(4);
        requireValid(scalar.length === width);
        if (composite || r.tag === 160) r.expect(params);
        if (!composite && r.tag === 161) r.expect(der(161,der(3,Uint8Array.of(0),curve.getPublicKey(scalar,false))));
        r.end();
    } else if (!input.publicKey) scalar = curve.utils.randomSecretKey();
    const publicKey = scalar ? curve.getPublicKey(scalar,false) : input.publicKey;
    requireValid(publicKey?.length === width*2+1 && publicKey[0] === 4 && curve.utils.isValidPublicKey(publicKey));
    const secret = scalar ? seq(integer(1),der(4,scalar),composite ? params : der(161,der(3,Uint8Array.of(0),publicKey))) : undefined;
    const format = composite ? 'der' : 'compact';
    return {
        publicKey,secret,
        sign(data): Uint8Array { requireValid(scalar,'Private key required'); return curve.sign(data,scalar,{format,lowS:false}); },
        verify(data,sig): boolean { return curve.verify(sig,data,publicKey,{format,lowS:false}); },
        destroy(): void { scalar?.fill(0); secret?.fill(0); },
    };
}

async function native(id:Algorithm, input:Input, bits?:number, supplied?:CryptoKeyPair): Promise<Material> {
    const hash = bits ? (bits === 4096 ? 'SHA-384' : 'SHA-256') : digest(id);
    const pss = id.includes('pss') || id.endsWith('MGF1');
    const elliptic = id === 'p256' || id === 'p384' || id === 'p521';
    const okp = id === 'ed25519' || id === 'ed448';
    const name = elliptic ? 'ECDSA' : okp ? (id === 'ed25519' ? 'Ed25519' : 'Ed448') :
        pss ? 'RSA-PSS' : 'RSASSA-PKCS1-v1_5';
    const algorithm = {name, hash, namedCurve:'P-' + id.slice(1), modulusLength:bits ?? 3072, publicExponent:Uint8Array.of(1,0,1)};
    const operation = {name,hash,saltLength:Number(hash.slice(4))/8};
    const algId = bits ? rsaId : identifier(id);
    const subtle = crypto.subtle;
    let priv: CryptoKey | undefined;
    let pub: CryptoKey;
    if (supplied) {
        priv = supplied.privateKey;
        pub = supplied.publicKey;
    } else if (input.publicKey) {
        pub = await subtle.importKey('spki',spki(algId,input.publicKey),algorithm,true,['verify']);
    } else if (input.secret) {
        const encoded = pkcs8(algId,okp ? der(4,input.secret) : input.secret);
        try { priv = await subtle.importKey('pkcs8',encoded,algorithm,true,['sign']); }
        finally { encoded.fill(0); }
        const {kty,n,e,crv,x,y} = await subtle.exportKey('jwk',priv);
        const jwk = elliptic || okp ? {kty:String(kty),crv:String(crv),x:String(x),...(y ? {y} : {})}
            : {kty:String(kty),n:String(n),e:String(e)};
        pub = await subtle.importKey('jwk',jwk,algorithm,true,['verify']);
    } else {
        const pair = await subtle.generateKey(algorithm,true,['sign','verify']);
        requireValid('privateKey' in pair);
        priv = pair.privateKey;
        pub = pair.publicKey;
    }
    for (const key of priv ? [priv,pub] : [pub]) {
        requireValid(key.algorithm.name === name,'Unexpected key algorithm');
        if (elliptic) requireValid('namedCurve' in key.algorithm && key.algorithm.namedCurve === algorithm.namedCurve);
        else if (!okp) {
            const rsa = key.algorithm as {name:string;hash:{name:string};modulusLength:number};
            requireValid(rsa.hash.name === hash && (bits ? rsa.modulusLength === bits : rsa.modulusLength >= 2048));
        }
    }
    const publicKey = unwrap(new Uint8Array(await subtle.exportKey('spki',pub)),algId,false);
    let secret: Uint8Array | undefined;
    if (priv?.extractable) {
        const bytes = new Uint8Array(await subtle.exportKey('pkcs8',priv));
        try {
            const raw = unwrap(bytes,algId,true);
            secret = (okp ? readValue(raw,4) : raw).slice();
        } finally { bytes.fill(0); }
    }
    return {
        publicKey,secret,
        async sign(data): Promise<Uint8Array> {
            requireValid(priv,'Private key required');
            return new Uint8Array(await subtle.sign(operation,priv,data));
        },
        verify(data,sig): Promise<boolean> { return subtle.verify(operation,pub,sig,data); },
        destroy(): void { priv = undefined; secret?.fill(0); },
    };
}

async function composite(id:CompositeMLDsaAlgorithm,input:Input): Promise<Material> {
    const label = registry[id][1];
    const pqId = ('ml-dsa-' + id.slice(5,7)) as keyof typeof ml;
    const size = ml[pqId].lengths.publicKey;
    const boundary = ml[pqId].lengths.signature;
    requireValid(size && boundary);
    const left = quantum(pqId,input.secret ? {secret:input.secret.slice(0,32)}
        : input.publicKey ? {publicKey:input.publicKey.slice(0,size)} : {});
    const tail: Input = input.secret ? {secret:input.secret.slice(32)} :
        input.publicKey ? {publicKey:input.publicKey.slice(size)} : {};
    const kind = id.slice(8,id.lastIndexOf('-'));
    const right = kind.startsWith('rsa') ? await native(id,tail,Number(kind.slice(3,7))) :
        kind === 'ed25519' || kind === 'ed448' ? ed(kind,tail) : ec(kind.slice(6) as keyof typeof curves,tail,true);
    const domain = new TextEncoder().encode('COMPSIG-' + label);
    const prefix = new TextEncoder().encode('CompositeAlgorithmSignatures2025');
    function representative(data:Bytes, context:Bytes): Bytes {
        requireValid(context.length <= 255,'Context exceeds 255 bytes');
        const prehash = id.endsWith('shake256') ? shake256(data,{dkLen:64}) :
            id.endsWith('sha256') ? sha256(data) : sha512(data);
        return concat(prefix,domain,Uint8Array.of(context.length),context,prehash);
    }
    const secret = left.secret && right.secret ? concat(left.secret,right.secret) : undefined;
    return {
        publicKey:concat(left.publicKey,right.publicKey),secret,
        async sign(data,context): Promise<Uint8Array> {
            const msg = representative(data,context);
            return concat(await left.sign(msg,domain),await right.sign(msg,new Uint8Array()));
        },
        async verify(data,signature,context): Promise<boolean> {
            const msg = representative(data,context);
            return signature.length > boundary && await left.verify(msg,signature.slice(0,boundary),domain) &&
                await right.verify(msg,signature.slice(boundary),new Uint8Array());
        },
        destroy(): void {
            left.destroy?.(); right.destroy?.();
            left.secret?.fill(0); right.secret?.fill(0); secret?.fill(0);
        },
    };
}

export async function material(id:Algorithm,input:Input,provider:DCCCryptoProvider, supplied?:CryptoKeyPair): Promise<Material> {
    if (provider === 'webcrypto') return native(id,input,undefined,supplied);
    if (isComposite(id)) return composite(id,input);
    if (id === 'ed25519' || id === 'ed448') return ed(id,input);
    if (id === 'p256' || id === 'p384' || id === 'p521') return ec(id,input,false);
    requireValid(family(id) === 'pq','RSA requires WebCrypto');
    return quantum(id as keyof typeof quantumSigners,input);
}
