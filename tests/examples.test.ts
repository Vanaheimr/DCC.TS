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

import { bytesToHex } from '@vanaheimr/metrological-cbor';
import { describe, expect, it } from 'vitest';
import { buildDcChargerCalibrationShowcase } from '../examples/dc-charger-calibration.js';
import { DigitalCalibrationCertificate } from '../src/index.js';

describe('DC fast-charger calibration example showcase', () => {

    it('constructs an XSD-valid PTB DCC v3.4.0 certificate, projects to CBOR Tag 44252, and passes GUM check', () => {
        const res = buildDcChargerCalibrationShowcase();

        expect(res.isValidXsd).toBe(true);
        expect(res.liveReadingMatch).toBe(true);
        expect(res.mcborBytes.byteLength).toBeGreaterThan(32);
        expect(bytesToHex(res.mcborBytes).toUpperCase()).toContain('D9ACDC');

        const reparsed = DigitalCalibrationCertificate.parse(res.xml);
        expect(reparsed.validate().isValid).toBe(true);
        expect(reparsed.toXmlString()).toBe(res.xml);
    });

});
