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

import {
    bytesToHex,
    parseDecimal,
    uncertainty,
} from '@vanaheimr/metrological-cbor';
import {
    DCCData,
    DCCFormula,
    DCCIdentification,
    DCCInfluenceCondition,
    DCCItem,
    DCCList,
    DCCMeasurand,
    DCCMeasurementResult,
    DCCMeasuringEquipment,
    DCCPrimitiveQuantity,
    DCCQuantity,
    DCCRefTypeDefinition,
    DCCRelativeUncertainty,
    DCCResult,
    DCCSoftware,
    DCCStatementMetaData,
    DCCUncertainty,
    DCCUsedMethod,
    DCCXmlSignature,
    DigitalCalibrationCertificate,
    amperes,
    celsius,
    decodeCertificateProjectionFromMcbor,
    encodeCertificateProjectionToMcbor,
    kilowattHours,
    ohms,
    samplesToDSIReal,
    toDSIHybridWithCoherentSI,
    toDSIReal,
    volts,
    type DCCSignatureResult,
} from '../src/index.js';
import { DCCKey } from '../src/crypto.js';

export interface DcChargerCalibrationShowcaseResult {
    readonly certificate:           DigitalCalibrationCertificate;
    readonly xml:                   string;
    readonly signedXml:             string;
    readonly isValidXsd:            boolean;
    readonly mcborBytes:            Uint8Array;
    readonly mcborHexPreview:       string;
    readonly liveReadingMatch:      boolean;
    readonly signatureVerification: DCCSignatureResult;
}

/**
 * End-to-end showcase constructing, validating, projecting, and hybrid-PQ signing a German
 * Eichrecht / PTB DCC v3.4.0 calibration certificate for a 400 kW DC fast-charging station.
 */
export async function buildDcChargerCalibrationShowcase(): Promise<DcChargerCalibrationShowcaseResult> {
    // 1. Live / reference mCBOR readings with exact decimal scale & GUM expanded uncertainties (k=2, p=0.95)
    const transferredEnergyReading = kilowattHours('50.000', {
        uncertainty: uncertainty({
            magnitude:           parseDecimal('0.025'),
            coverageFactor:      parseDecimal('2'),
            coverageProbability: parseDecimal('0.95'),
            distribution:        'normal',
        }),
    });

    const dcCurrentReading = amperes('500.00', {
        uncertainty: uncertainty({
            magnitude:           parseDecimal('0.10'),
            coverageFactor:      parseDecimal('2'),
            coverageProbability: parseDecimal('0.95'),
            distribution:        'normal',
        }),
    });

    // Type A statistical evaluation from 5 repeated 800 V observations in pure BigInt arithmetic
    const repeatedDcVoltage = samplesToDSIReal(
        ['800.01', '799.99', '800.00', '800.02', '799.98'],
        '\\volt',
        {
            uniqueId:            'u_dc_voltage_800v',
            label:               'Mean DC Output Voltage',
            decimalPlaces:       4,
            coverageFactor:      '2',
            coverageProbability: '0.95',
        },
    );

    // Coherent SI (180.000 MJ) + legal Eichrecht unit (50.000 kWh) <si:hybrid>
    const hybridTransferredEnergy = toDSIHybridWithCoherentSI(transferredEnergyReading, {
        label: 'Delivered DC Energy',
    });

    // 2. Assemble the strongly-typed PTB DCC v3.4.0 certificate
    const certificate = new DigitalCalibrationCertificate({
        reportTitle: {
            de: 'Kalibrierschein — DC-Schnellladeeinrichtung',
            en: 'Calibration Certificate — DC Fast-Charging Station',
        },
        administrativeData: {
            dccSoftware: [
                new DCCSoftware({
                    name:    '@vanaheimr/dcc',
                    release: '0.7.0',
                    type:    'library',
                }),
            ],
            refTypeDefinitions: [
                new DCCRefTypeDefinition({
                    name:      'PTB Basic Metrology Vocabulary',
                    namespace: 'basic',
                    link:      'https://ptb.de/dcc/refTypes/basic',
                    release:   '3.4.0',
                }),
            ],
            coreData: {
                countryCodeISO3166_1:      'DE',
                usedLangCodeISO639_1:      ['de', 'en'],
                mandatoryLangCodeISO639_1: ['de'],
                uniqueIdentifier:          'DCC-OCC-2026-HPC-0400',
                beginPerformanceDate:      '2026-12-18',
                endPerformanceDate:        '2026-12-19',
                performanceLocation:       'laboratory',
                issueDate:                 '2026-12-19',
            },
            items: [
                new DCCItem({
                    id:              'item_hpc_charger',
                    name:            { de: 'DC-Schnellladesäule 400 kW', en: '400 kW DC Fast Charger' },
                    model:           'Chargy-HPC-400',
                    identifications: [
                        new DCCIdentification({
                            issuer:  'manufacturer',
                            value:   'OCC-HPC-2026-0042',
                            name:    'Serial Number',
                            refType: 'basic_serialNumber',
                        }),
                    ],
                }),
            ],
            calibrationLaboratory: {
                calibrationLaboratoryCode: 'D-K-15000-01-00',
                contact: {
                    name:     'GraphDefined Metrology Laboratory',
                    eMail:    'metrology@graphdefined.com',
                    location: {
                        street:      'Biberweg',
                        streetNo:    '28',
                        postCode:    '07749',
                        city:        'Jena',
                        countryCode: 'DE',
                    },
                },
                cryptElectronicSignature: true,
            },
            respPersons: [
                {
                    person:                   { name: 'Dr.-Ing. Achim Metrologe' },
                    role:                     'Calibration Engineer',
                    mainSigner:               true,
                    cryptElectronicSignature: true,
                },
            ],
            customer: {
                name:     'Autobahn Schnellladenetz GmbH',
                location: {
                    street:      'Friedrichstraße',
                    streetNo:    '100',
                    postCode:    '10117',
                    city:        'Berlin',
                    countryCode: 'DE',
                },
            },
            statements: [
                new DCCStatementMetaData({
                    name:                { de: 'Eichrecht-Konformitätsbewertung', en: 'Legal Metrology Conformity' },
                    countryCodesISO3166: ['DE'],
                    convention:          'MessEV / PTB-A 50.7',
                    traceable:           true,
                    valid:               true,
                    conformity:          'pass',
                }),
            ],
        },
        measurementResults: {
            measurands: [
                new DCCMeasurand({
                    name: { de: 'Abgegebene Gleichstrom-Energie', en: 'Transferred DC Electrical Energy' },
                }),
            ],
            usedMethods: [
                new DCCUsedMethod({
                    name:                 'Four-Wire DC Reference Comparison with Cable Loss Compensation',
                    norms:                ['PTB-A 50.7', 'IEC 62053-41'],
                    usedMethodQuantities: [
                        new DCCPrimitiveQuantity({
                            name:  'Calibrated DC Cable Resistance',
                            value: toDSIReal(ohms('0.00240')),
                        }),
                    ],
                }),
            ],
            measuringEquipments: [
                new DCCMeasuringEquipment({
                    name:  'Precision DC Power Standard',
                    model: 'ZERA-COM5003-DC',
                    identifications: [
                        new DCCIdentification({ issuer: 'calibrationLaboratory', value: 'STD-DC-001' }),
                    ],
                }),
            ],
            influenceConditions: [
                new DCCInfluenceCondition({
                    name:   'Ambient Temperature',
                    status: 'afterAdjustment',
                    data:   new DCCData([
                        new DCCQuantity({
                            name:  'Laboratory Air Temperature',
                            value: toDSIReal(celsius('23.1')),
                        }),
                    ]),
                }),
            ],
            measurementResults: [
                new DCCMeasurementResult({
                    name:    { de: 'Kalibrierergebnisse', en: 'Calibration Results' },
                    results: [
                        new DCCResult({
                            name: 'High-Power 400 kW Load Point (800 V / 500 A)',
                            data: new DCCData([
                                DCCFormula.fromLatex('E_{\\mathrm{out}} = U_{\\mathrm{DC}} \\cdot I_{\\mathrm{DC}} \\cdot t - R_{\\mathrm{cable}} \\cdot I_{\\mathrm{DC}}^2 \\cdot t'),
                                new DCCList({
                                    name:          'Load Point Quantities',
                                    dateTime:      '2026-12-19T08:30:00Z',
                                    listDimension: 1,
                                    items:         [
                                        new DCCQuantity({
                                            id:      'qty_dc_voltage',
                                            name:    'DC Output Voltage',
                                            refType: 'basic_measuredValue',
                                            value:   repeatedDcVoltage,
                                        }),
                                        new DCCQuantity({
                                            id:      'qty_dc_current',
                                            name:    'DC Output Current',
                                            refType: 'basic_measuredValue',
                                            value:   toDSIReal(dcCurrentReading),
                                            uncertainties: [
                                                new DCCUncertainty({
                                                    name:    'Relative Current Uncertainty',
                                                    content: new DCCRelativeUncertainty({
                                                        value:               '0.02',
                                                        unit:                '\\percent',
                                                        coverageFactor:      '2',
                                                        coverageProbability: '0.95',
                                                        distribution:        'normal',
                                                    }),
                                                }),
                                            ],
                                        }),
                                        new DCCQuantity({
                                            id:      'qty_dc_energy',
                                            name:    'Transferred DC Energy',
                                            refType: ['basic_measuredValue', 'eichrecht_transferredEnergy'],
                                            value:   hybridTransferredEnergy,
                                        }),
                                    ],
                                }),
                            ]),
                        }),
                    ],
                }),
            ],
        },
    });

    // 3. Validate offline against PTB DCC v3.4.0 + D-SI v2.3.0 + XMLDSig XSDs
    const validation = certificate.validate();
    const xml        = certificate.toXmlString();

    // 4. Encode all certificate quantities into compact CBOR Tag 44252 binary document & verify roundtrip
    const mcborBytes = encodeCertificateProjectionToMcbor(certificate, { lang: 'en' });
    void decodeCertificateProjectionFromMcbor(mcborBytes);

    // 5. Verify live field reading against certified Type A voltage quantity using exact BigInt GUM compatibility
    const liveFieldVoltage = volts('800.01', {
        uncertainty: uncertainty({ magnitude: parseDecimal('0.01') }),
    });
    const liveReadingMatch = repeatedDcVoltage.isCompatibleWith(liveFieldVoltage);

    // 6. Sign the DCC with an RFC 10073 hybrid post-quantum + classical composite key
    //    (ML-DSA-65 + ECDSA P-384 + SHA-512), wipe private key material, and verify under 'RequireHybrid'
    const signingKey = await DCCKey.generateKey('mldsa65-ecdsa-p384-sha512');
    let signedXml: string;
    let trustedVerifierKey: DCCKey;
    try {
        trustedVerifierKey = await DCCKey.importSubjectPublicKeyInfo(
            signingKey.algorithm,
            signingKey.exportSubjectPublicKeyInfo(),
        );
        signedXml = await certificate.signToXmlString({ signingKey });
    } finally {
        signingKey.destroy();
    }

    const signatureVerification = await DCCXmlSignature.verify(signedXml, {
        trustedKeys: [trustedVerifierKey],
        policy:      'RequireHybrid',
    });

    return {
        certificate,
        xml,
        signedXml,
        isValidXsd:      validation.isValid,
        mcborBytes,
        mcborHexPreview: bytesToHex(mcborBytes).slice(0, 96),
        liveReadingMatch,
        signatureVerification,
    };
}

// Execute when invoked directly via `npm run examples` (`tsx examples/dc-charger-calibration.ts`)
const isMainModule = typeof process !== 'undefined' &&
    Array.isArray(process.argv) &&
    process.argv[1]?.replace(/\\/g, '/').endsWith('examples/dc-charger-calibration.ts') === true;

if (isMainModule) {
    const res = await buildDcChargerCalibrationShowcase();
    console.log(`DCC v3.4.0 ID:        ${res.certificate.administrativeData.coreData.uniqueIdentifier}`);
    console.log(`Offline XSD valid:    ${String(res.isValidXsd)}`);
    console.log(`XML size:             ${res.xml.length} chars (signed: ${res.signedXml.length} chars)`);
    console.log(`mCBOR Tag 44252:      ${res.mcborBytes.byteLength} bytes (${res.mcborHexPreview}...)`);
    console.log(`GUM live check (k=2): ${String(res.liveReadingMatch)}`);
    console.log(`Hybrid XMLDSig:       ${String(res.signatureVerification.allValid)} (${res.signatureVerification.signatures.join(', ')}, policy=RequireHybrid)`);
}
