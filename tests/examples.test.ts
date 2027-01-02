/*
 * Copyright (c) 2026-2027 GraphDefined GmbH <achim.friedland@graphdefined.com>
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

import { bytesToHex } from '@vanaheimr/metrological-cbor';
import { describe, expect, it } from 'vitest';
import { buildDcChargerCalibrationShowcase } from '../examples/dc-charger-calibration.js';
import { DCCKey } from '../src/crypto.js';
import { DCCSchema, DCCXmlSignature, DigitalCalibrationCertificate } from '../src/index.js';

describe('DC fast-charger calibration example showcase', () => {

    it('constructs an XSD-valid PTB DCC v3.4.0 certificate, projects to CBOR Tag 44252, passes GUM check, and verifies hybrid PQ+classical XMLDSig', async () => {
        const res = await buildDcChargerCalibrationShowcase();

        expect(res.isValidXsd).toBe(true);
        expect(res.liveReadingMatch).toBe(true);
        expect(res.mcborBytes.byteLength).toBeGreaterThan(32);
        expect(bytesToHex(res.mcborBytes).toUpperCase()).toContain('D9ACDC');

        const reparsed = DigitalCalibrationCertificate.parse(res.xml);
        expect(reparsed.validate().isValid).toBe(true);
        expect(reparsed.toXmlString()).toBe(res.xml);

        expect(res.signatureVerification.allValid).toBe(true);
        expect(res.signatureVerification.isHybridProtected).toBe(true);
        expect(res.signatureVerification.isQuantumResistant).toBe(true);
        expect(res.signatureVerification.signatures).toStrictEqual(['mldsa65-ecdsa-p384-sha512']);
        expect(res.signatureVerification.errors).toStrictEqual([]);

        expect(DCCSchema.validate(res.signedXml).isValid).toBe(true);
        const reparsedSigned = DigitalCalibrationCertificate.parse(res.signedXml);
        expect(reparsedSigned.signatures).toHaveLength(1);

        // Tampering with a certified measurement digit must fail signature verification
        const tamperedXml = res.signedXml.replace('50.000', '50.001');
        expect(tamperedXml).not.toBe(res.signedXml);
        const tamperedResult = await DCCXmlSignature.verify(tamperedXml, {
            importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo,
            policy:            'RequireHybrid',
        });
        expect(tamperedResult.allValid).toBe(false);
    });

});
