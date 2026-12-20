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

import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rootCertificates } from 'node:tls';
import {
    METROLOGICAL_VALUE_TAG,
    cbor,
    decode,
    encode,
    walk,
    type CborValue,
} from '@vanaheimr/metrological-cbor';
import { describe, expect, it } from 'vitest';
import { CompositeMLDsaAlgorithm, DCCKey } from '../src/crypto.js';
import {
    COSE_SIGN_TAG,
    DCCAdministrativeData,
    DCCByteData,
    DCCCalibrationLaboratory,
    DCCContact,
    DCCContactNotStrict,
    DCCCoreData,
    DCCData,
    DCCEquipmentClass,
    DCCFormula,
    DCCFormulaUncertainty,
    DCCHash,
    DCCIdentification,
    DCCInfluenceCondition,
    DCCInformationSource,
    DCCInstrumentQuantity,
    DCCItem,
    DCCItemList,
    DCCList,
    DCCLocation,
    DCCMcborError,
    DCCMcborSignature,
    DCCMeasurand,
    DCCMeasurandSpecification,
    DCCMeasurementResult,
    DCCMeasurementResultList,
    DCCMeasuringEquipment,
    DCCMeasuringEquipmentList,
    DCCPerformanceLocation,
    DCCPositionCoordinates,
    DCCPrimitiveQuantity,
    DCCQuantity,
    DCCRefList,
    DCCRefTypeDefinition,
    DCCRelativeUncertainty,
    DCCReportAmendedSubstituted,
    DCCRespPerson,
    DCCResult,
    DCCRichContent,
    DCCSchema,
    DCCSignaturePolicy,
    DCCSoftware,
    DCCStatementMetaData,
    DCCText,
    DCCUncertainty,
    DCCUsedMethod,
    DCCVariable,
    DCCXml,
    DCCXmlError,
    DCCXmlSignature,
    DSIComplex,
    DSIComplexList,
    DSIComplexListXmlList,
    DSIConstant,
    DSICorrelations,
    DSICovarianceMatrix,
    DSICoverageIntervalMU,
    DSIDependenciesMU,
    DSIExpandedMU,
    DSIHybrid,
    DSIList,
    DSIMultiDependenciesMU,
    DSIQuantityKindPid,
    DSIReal,
    DSIRealInterval,
    DSIRealIntervalXmlList,
    DSIRealList,
    DSIRealListXmlList,
    DSIRegionMU,
    DSIStandardMU,
    DSIUnitPid,
    DigitalCalibrationCertificate,
    MCBOR_DCC_MEDIA_TYPE,
    SELF_DESCRIBED_CBOR_TAG,
    certificateToMcborJson,
    certificateToMcborJsonText,
    covarianceComponent,
    createXmlElement,
    decodeCertificateFromMcbor,
    encodeCertificateToMcbor,
    formatDSIDecimal,
    qname,
    textElement,
    xmlAttribute,
    xmlComment,
    xmlText,
} from '../src/index.js';

const MINIMAL_DCC_PATH = resolve(import.meta.dirname, 'assets/minimal_v3.4.0.xml');
const MINIMAL_DCC_XML  = readFileSync(MINIMAL_DCC_PATH, 'utf8');

function buildCertificateWithDataItems(items: ConstructorParameters<typeof DCCData>[0]): DigitalCalibrationCertificate {
    return new DigitalCalibrationCertificate({
        schemaLocation:     DCCSchema.DEFAULT_SCHEMA_LOCATION,
        administrativeData: {
            dccSoftware:           [new DCCSoftware({ name: '@vanaheimr/dcc', release: '0.2.0', type: 'library' })],
            coreData:              {
                countryCodeISO3166_1:      'DE',
                usedLangCodeISO639_1:      ['en'],
                mandatoryLangCodeISO639_1: ['en'],
                uniqueIdentifier:          'DCC-MCBOR-TEST-01',
                beginPerformanceDate:      '2026-12-20',
                endPerformanceDate:        '2026-12-20',
                performanceLocation:       'laboratory',
            },
            items:                 [
                new DCCItem({
                    name:            'Reference Meter',
                    identifications: [new DCCIdentification({ issuer: 'manufacturer', value: 'SN-MCBOR-01' })],
                }),
            ],
            calibrationLaboratory: { contact: { name: 'PTB Lab', location: { city: 'Braunschweig', countryCode: 'DE' } } },
            respPersons:           [{ person: { name: 'Dr. Signer' }, mainSigner: true }],
            customer:              { name: 'EV Operator', location: { city: 'Jena', countryCode: 'DE' } },
        },
        measurementResults: [
            new DCCMeasurementResult({
                name:    'Calibration Results',
                results: [
                    new DCCResult({
                        name: 'Primary Data',
                        data: new DCCData(items),
                    }),
                ],
            }),
        ],
    });
}

function assertLosslessRoundTrip(cert: DigitalCalibrationCertificate): Uint8Array {
    const canonicalXml1 = cert.toCanonicalXmlString();
    const mcbor1        = encodeCertificateToMcbor(cert);
    const decoded1      = decodeCertificateFromMcbor(mcbor1);
    const canonicalXml2 = decoded1.toCanonicalXmlString();

    expect(canonicalXml2).toBe(canonicalXml1);

    const reparsedFromXml = DigitalCalibrationCertificate.parse(canonicalXml2);
    const mcbor2          = reparsedFromXml.toMcborBytes();
    expect(mcbor2).toEqual(mcbor1);

    return mcbor1;
}

describe('mCBOR-DCC Phase 1 & 2: Canonical DCC-XML Profile and Lossless Deterministic Codec', () => {

    it('preserves @xsi:schemaLocation on minimal_v3.4.0.xml, round-trips byte-identically, and supports parseAuto', () => {
        const cert = DigitalCalibrationCertificate.parse(MINIMAL_DCC_XML);
        expect(cert.schemaLocation).toBe('https://ptb.de/dcc https://ptb.de/dcc/v3.4.0-rc.4/dcc.xsd');
        expect(cert.validate().isValid).toBe(true);

        const canonicalXml = cert.toCanonicalXmlString();
        expect(canonicalXml.startsWith(
            '<?xml version="1.0" encoding="UTF-8"?><dcc:digitalCalibrationCertificate xmlns:dcc="https://ptb.de/dcc" xmlns:si="https://ptb.de/si" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="https://ptb.de/dcc https://ptb.de/dcc/v3.4.0-rc.4/dcc.xsd" schemaVersion="3.4.0-rc.4">',
        )).toBe(true);
        expect(canonicalXml).not.toContain('\n');

        const mcbor = assertLosslessRoundTrip(cert);

        // Leading Self-Described CBOR Tag 55799 = 0xD9 0xD9 0xF7
        expect(mcbor[0]).toBe(0xd9);
        expect(mcbor[1]).toBe(0xd9);
        expect(mcbor[2]).toBe(0xf7);

        // parseAuto across string XML, UTF-8 XML bytes (with BOM and with leading whitespace), and binary mCBOR
        expect(DigitalCalibrationCertificate.parseAuto(MINIMAL_DCC_XML).toCanonicalXmlString()).toBe(canonicalXml);
        const xmlBytesWithBom = new TextEncoder().encode(`\uFEFF${MINIMAL_DCC_XML}`);
        expect(DigitalCalibrationCertificate.parseAuto(xmlBytesWithBom).toCanonicalXmlString()).toBe(canonicalXml);
        const xmlWithoutDecl = MINIMAL_DCC_XML.replace(/^<\?xml[^?]*\?>\s*/, '');
        const xmlBytesWithLeadingWs = new TextEncoder().encode(`  \n\t${xmlWithoutDecl}`);
        expect(DigitalCalibrationCertificate.parseAuto(xmlBytesWithLeadingWs).toCanonicalXmlString()).toBe(canonicalXml);
        expect(DigitalCalibrationCertificate.parseAuto(mcbor).toCanonicalXmlString()).toBe(canonicalXml);
    });

    it('emits naked CBOR Tag 44252 directly for standard <si:real> readings and yields readable mJSON-DCC', () => {
        const cert = buildCertificateWithDataItems([
            new DCCQuantity({
                id:      'qty_voltage',
                name:    'DC Output Voltage',
                refType: ['basic_measuredValue'],
                value:   new DSIReal({
                    value:       '800.00',
                    unit:        '\\volt',
                    uncertainty: new DSIExpandedMU({
                        valueExpandedMU:     '0.12',
                        coverageFactor:      '2',
                        coverageProbability: '0.95',
                        distribution:        'normal',
                    }),
                }),
            }),
            new DCCQuantity({
                id:    'qty_power',
                name:  'Charging Power',
                value: new DSIReal({
                    value: '22.50',
                    unit:  '\\kilo\\watt',
                }),
            }),
        ]);

        const mcbor = assertLosslessRoundTrip(cert);
        const ast   = decode(mcbor, { strict: true });

        let tag44252Count = 0;
        walk(ast, item => {
            if (item.type === 'tag' && item.tag === BigInt(METROLOGICAL_VALUE_TAG)) {
                tag44252Count += 1;
            }
        });
        expect(tag44252Count).toBe(2);

        const jsonTree = certificateToMcborJson(mcbor) as Record<string, unknown>;
        expect(jsonTree['format']).toBe('mCBOR-DCC');
        expect(jsonTree['formatVersion']).toBe(1);

        const jsonText = certificateToMcborJsonText(cert);
        expect(jsonText).toContain('800.00');
        expect(jsonText).toContain('22.50');
        expect(jsonText).toContain('kW');
    });

    it('preserves exact decimal scales (800.00 vs 800.0 vs 800), > MAX_SAFE_INTEGER, 1e-28, and 5e2', () => {
        const scale800_00 = new DSIReal({ value: '800.00', unit: '\\volt' });
        const scale800_0  = new DSIReal({ value: '800.0',  unit: '\\volt' });
        const scale800    = new DSIReal({ value: '800',    unit: '\\volt' });
        const hugeInt     = new DSIReal({ value: '12345678901234567890123456', unit: '\\one' });
        const hugeDec     = new DSIReal({ value: '12345678901234567890.1234',  unit: '\\kilo\\watt\\hour' });
        const tinySci     = new DSIReal({ value: '1e-28',  unit: '\\ampere' });
        const posSci      = new DSIReal({ value: '5e2',    unit: '\\hertz' });

        const certA = buildCertificateWithDataItems([new DCCQuantity({ value: scale800_00 })]);
        const certB = buildCertificateWithDataItems([new DCCQuantity({ value: scale800_0 })]);
        const certC = buildCertificateWithDataItems([new DCCQuantity({ value: scale800 })]);

        const bytesA = assertLosslessRoundTrip(certA);
        const bytesB = assertLosslessRoundTrip(certB);
        const bytesC = assertLosslessRoundTrip(certC);

        expect(bytesA).not.toEqual(bytesB);
        expect(bytesB).not.toEqual(bytesC);
        expect(bytesA).not.toEqual(bytesC);

        const certExtreme = buildCertificateWithDataItems([
            new DCCQuantity({ value: scale800_00 }),
            new DCCQuantity({ value: scale800_0 }),
            new DCCQuantity({ value: scale800 }),
            new DCCQuantity({ value: hugeInt }),
            new DCCQuantity({ value: hugeDec }),
            new DCCQuantity({ value: tinySci }),
            new DCCQuantity({ value: posSci }),
        ]);

        const extremeBytes = assertLosslessRoundTrip(certExtreme);
        const restored     = DigitalCalibrationCertificate.fromMcborBytes(extremeBytes);
        const restoredReals = restored.allQuantities().map(q => q.dsiQuantity as DSIReal);

        expect(restoredReals.map(r => formatDSIDecimal(r.value))).toEqual([
            '800.00',
            '800.0',
            '800',
            '12345678901234567890123456',
            '12345678901234567890.1234',
            '0.0000000000000000000000000001',
            '5e2',
        ]);
    });

    it('round-trips all complex D-SI v2.3.0 quantity, list, and uncertainty variants losslessly', () => {
        const cov2x2 = new DSICovarianceMatrix([
            [covarianceComponent('0.0004', '\\ohm\\tothe{2}'), covarianceComponent('0.0001', '\\ohm\\tothe{2}')],
            [covarianceComponent('0.0001', '\\ohm\\tothe{2}'), covarianceComponent('0.0009', '\\ohm\\tothe{2}')],
        ]);

        const ellipsoidalRegion = new DSIRegionMU({
            regionKind:          'ellipsoidal',
            covarianceMatrix:    cov2x2,
            coverageFactor:      '2.45',
            coverageProbability: '0.95',
            distribution:        'normal',
            degreesOfFreedom:    'INF',
        });

        const rectangularRegion = new DSIRegionMU({
            regionKind:       'rectangular',
            covarianceMatrix: cov2x2,
            coverageFactor:   '2',
            degreesOfFreedom: 'NaN',
        });

        const dep1 = new DSIDependenciesMU({
            inputQuantityIds:          ['u_in_1', 'u_in_2'],
            valueContributionsMU:      ['0.03', '-0.01'],
            valueStandardMU:           '0.0316',
            labels:                    ['gain', 'offset'],
            effectiveDegreesOfFreedom: '50',
        });
        const dep2 = new DSIDependenciesMU({
            inputQuantityIds:          ['u_in_1', 'u_in_2'],
            valueContributionsMU:      ['0.01', '0.04'],
            effectiveDegreesOfFreedom: 'INF',
        });
        const multiDeps = new DSIMultiDependenciesMU([dep1, dep2]);

        const correlations = new DSICorrelations(['0.85', 'NaN'], ['u_in_1', 'u_in_2']);

        const realWithMetadataAndCorrelations = new DSIReal({
            value:            '100.000',
            unit:             '\\volt',
            uniqueId:         'u_in_1',
            label:            'Primary Voltage',
            quantityKind:     DSIQuantityKindPid.QUDTVoltage,
            unitPid:          DSIUnitPid.SIDFVolt,
            significantDigit: -3,
            dateTime:         '2026-12-20T12:00:00Z',
            uncertainty:      new DSIStandardMU({
                valueStandardMU:        '0.005',
                distribution:           'beta',
                distributionParameter1: '2.0',
                distributionParameter2: '5.0',
                degreesOfFreedom:       'INF',
                correlations,
            }),
        });

        const realWithCoverageInterval = new DSIReal({
            value:       '10.00',
            unit:        '\\ampere',
            uniqueId:    'u_in_2',
            uncertainty: new DSICoverageIntervalMU({
                valueStandardMU:        '0.02',
                intervalMin:            '9.96',
                intervalMax:            '10.05',
                coverageProbability:    '0.95',
                distribution:           'asymmetric',
                distributionParameter1: '1.0',
                distributionParameter2: '1.5',
                degreesOfFreedom:       '25',
            }),
        });

        const realWithDependencies = new DSIReal({
            value:       '1000.00',
            unit:        '\\watt',
            uncertainty: dep1,
        });

        const complexCartesian = DSIComplex.fromCartesian({
            valueReal:            '50.00',
            valueImag:            '-12.34',
            unit:                 '\\ohm',
            componentUniqueIds:   ['z_re', 'z_im'],
            label:                'Impedance Z',
            quantityKind:         new DSIQuantityKindPid('SIDF', 'https://si-digital-framework.org/quantities/impedance'),
            unitPid:              DSIUnitPid.SIDFOhm,
            dateTime:             '2026-12-20T12:01:00Z',
            bivariateUncertainty: ellipsoidalRegion,
        });

        const complexPolar = DSIComplex.fromPolar({
            valueMagnitude:       '51.50',
            valuePhase:           '-0.2419',
            unit:                 '\\ohm',
            unitPhase:            '\\radian',
            unitPid:              DSIUnitPid.SIDFOhm,
            unitPhasePid:         new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/radian'),
            bivariateUncertainty: multiDeps,
        });

        const realInterval = new DSIRealInterval({
            lowerBound:          '18.0',
            lowerBoundInclusive: true,
            upperBound:          '25.0',
            upperBoundInclusive: false,
            unit:                '\\degreecelsius',
            label:               'Permissible Temperature Band',
            unitPid:             DSIUnitPid.SIDFDegreeCelsius,
            dateTime:            '2026-12-20T12:02:00Z',
        });

        const constant = new DSIConstant({
            value:                  '299792458',
            unit:                   '\\metre\\second\\tothe{-1}',
            uniqueId:               'const_c0',
            label:                  'Speed of Light',
            significantDigit:       0,
            dateTime:               '2026-12-20T00:00:00Z',
            valueStandardMU:        '0',
            distribution:           'normal',
            distributionParameter1: '0',
            distributionParameter2: '1',
            degreesOfFreedom:       'INF',
            correlations,
        });

        const hybrid = new DSIHybrid([
            new DSIReal({ value: '180.000', unit: '\\mega\\joule' }),
            new DSIReal({ value: '50.000',  unit: '\\kilo\\watt\\hour' }),
        ]);

        const sharedUnc = new DSIExpandedMU({
            valueExpandedMU:     '0.05',
            coverageFactor:      '2',
            coverageProbability: '0.95',
        });
        const realList = new DSIRealList({
            label:                     'Voltage Sweep',
            dateTime:                  '2026-12-20T12:05:00Z',
            listUnit:                  '\\volt',
            listUnivariateUncertainty: sharedUnc,
            multivariateUncertainty:   rectangularRegion,
            items:                     [
                new DSIReal({ value: '400.00', unit: '\\volt', uncertainty: sharedUnc }),
                new DSIReal({ value: '800.00', unit: '\\volt', uncertainty: sharedUnc }),
            ],
        });

        const realListXmlList = new DSIRealListXmlList({
            values:                  ['100.0', '200.0'],
            units:                   ['\\ampere'],
            uniqueIds:               ['i_1', 'i_2'],
            labels:                  ['pt1', 'pt2'],
            quantityKinds:           [DSIQuantityKindPid.QUDTElectricCurrent],
            unitPids:                [DSIUnitPid.SIDFAmpere],
            significantDigits:       [-1, -1],
            dateTimes:               ['2026-12-20T12:10:00Z'],
            univariateUncertainties: [
                new DSIStandardMU({ valueStandardMU: '0.1', distribution: 'normal', degreesOfFreedom: '10' }),
                new DSIStandardMU({ valueStandardMU: '0.2', distribution: 'normal', degreesOfFreedom: '10' }),
            ],
            multivariateUncertainty: rectangularRegion,
        });

        const realIntervalXmlList = new DSIRealIntervalXmlList({
            lowerBounds:          ['0.0', '10.0'],
            upperBounds:          ['10.0', '20.0'],
            lowerBoundsInclusive: true,
            upperBoundsInclusive: false,
            units:                ['\\volt'],
            labels:               ['low', 'high'],
            unitPids:             [DSIUnitPid.SIDFVolt],
            quantityKinds:        [DSIQuantityKindPid.QUDTVoltage],
            dateTimes:            ['2026-12-20T12:11:00Z'],
        });

        const complexList = new DSIComplexList({
            label:                    'Polar Impedance List',
            listUnit:                 '\\ohm',
            listUnitPhase:            '\\radian',
            listBivariateUncertainty: ellipsoidalRegion,
            items:                    [
                DSIComplex.fromPolar({
                    valueMagnitude:       '10.0',
                    valuePhase:           '0.1',
                    unit:                 '\\ohm',
                    unitPhase:            '\\radian',
                    bivariateUncertainty: ellipsoidalRegion,
                }),
                DSIComplex.fromPolar({
                    valueMagnitude:       '20.0',
                    valuePhase:           '0.2',
                    unit:                 '\\ohm',
                    unitPhase:            '\\radian',
                    bivariateUncertainty: ellipsoidalRegion,
                }),
            ],
        });

        const complexListXmlListCart = DSIComplexListXmlList.fromCartesian({
            realValues:           ['1.0', '2.0'],
            imagValues:           ['-0.5', '-1.5'],
            units:                ['\\ohm'],
            bivariateUncertainty: ellipsoidalRegion,
        });

        const complexListXmlListPolar = DSIComplexListXmlList.fromPolar({
            magnitudes:              ['1.1', '2.5'],
            phases:                  ['-0.4', '-0.6'],
            units:                   ['\\ohm'],
            phaseUnits:              ['\\radian'],
            multivariateUncertainty: multiDeps,
        });

        const compositeDsiList = new DSIList({
            label:    'Composite Matrix',
            dateTime: '2026-12-20T12:15:00Z',
            children: [
                realList,
                realListXmlList,
                complexList,
                complexListXmlListCart,
                complexListXmlListPolar,
            ],
        });

        const cert = buildCertificateWithDataItems([
            new DCCQuantity({ value: realWithMetadataAndCorrelations }),
            new DCCQuantity({ value: realWithCoverageInterval }),
            new DCCQuantity({ value: realWithDependencies }),
            new DCCQuantity({ value: complexCartesian }),
            new DCCQuantity({ value: complexPolar }),
            new DCCQuantity({ value: realInterval }),
            new DCCQuantity({ value: constant }),
            new DCCQuantity({ value: hybrid }),
            new DCCQuantity({ value: compositeDsiList }),
            new DCCQuantity({ value: { kind: 'noQuantity', content: DCCRichContent.of('Visual inspection passed') } }),
            new DCCQuantity({ value: { kind: 'charsXMLList', values: ['MODE_A', 'MODE_B'] } }),
        ]);

        expect(cert.validate().errors).toEqual([]);

        // Verify <si:realList> suppressed redundant child <si:unit> and <si:measurementUncertaintyUnivariate>
        const canonicalBefore = cert.toCanonicalXmlString();
        expect(canonicalBefore).toContain('<si:listUnit>\\volt</si:listUnit>');
        expect(canonicalBefore).toContain('<si:real><si:value>400.00</si:value></si:real>');

        const mcbor = assertLosslessRoundTrip(cert);

        // Also test standalone realIntervalXMLList (permitted on D-SI quantity nodes / custom XML)
        const certWithIntervalListInXml = buildCertificateWithDataItems([
            new DCCXml({ element: realIntervalXmlList.toXml() }),
        ]);
        expect(certWithIntervalListInXml.validate().errors).toEqual([]);
        assertLosslessRoundTrip(certWithIntervalListInXml);

        expect(certificateToMcborJson(mcbor)).toBeTruthy();
    });

    it('round-trips all DCC sections, LaTeX & MathML formulas, attributed lists, repeated location fields, custom XML, comment, and compact binary byteData', () => {
        const binaryPayload = new Uint8Array(256);
        for (let i = 0; i < binaryPayload.length; i++) {
            binaryPayload[i] = i & 0xff;
        }
        const pdfDoc = DCCByteData.fromBytes(binaryPayload, {
            id:          'doc_1',
            refType:     ['basic_document'],
            name:        { de: 'Zertifikat', en: 'Certificate' },
            description: new DCCRichContent({
                id:    'rc_doc',
                name:  'Rich Description',
                items: [
                    { kind: 'content', content: { value: 'Embedded PDF', lang: 'en', id: 'str_1' } },
                    { kind: 'formula', formula: DCCFormula.fromLatex('y = m x + b') },
                ],
            }),
            fileName:    'report.pdf',
            mimeType:    'application/pdf',
        });

        const dataAttachment = DCCByteData.fromBytes(binaryPayload, {
            id:       'byte_data_1',
            refType:  ['basic_attachment'],
            name:     'Raw Binary Calibration Table',
            fileName: 'table.bin',
            mimeType: 'application/octet-stream',
        });

        const mathmlNs = 'http://www.w3.org/1998/Math/MathML';
        const strictSiForeignXml = new DSIReal({ value: '1.0000', unit: '\\one', label: 'ScaleFactor' }).toXml();
        const mathmlFormula = new DCCFormula({
            id:                   'fml_mathml',
            refType:              'basic_formula',
            expression:           {
                kind:   'mathml',
                mathml: new DCCXml({
                    id:      'mathml_box',
                    element: strictSiForeignXml,
                }),
            },
            parameters:           [
                new DCCPrimitiveQuantity({
                    id:    'param_1',
                    name:  'Gain',
                    index: 0,
                    value: new DSIReal({ value: '1.0002', unit: '\\one' }),
                }),
            ],
            parametersAttributes: { id: 'params_attr_id', refType: ['basic_parameters'] },
            variables:            [
                new DCCVariable({
                    id:                   'var_1',
                    name:                 'Input Voltage',
                    inputQuantityRefList: new DCCRefList({
                        id:      'reflist_1',
                        refType: 'basic_input',
                        index:   0,
                        refs:    [{ refId: 'qty_1' }, {}],
                    }),
                    domain: {
                        kind:       'domain',
                        attributes: { id: 'dom_attr_id', refType: ['basic_domain'] },
                        quantities: [
                            new DCCPrimitiveQuantity({
                                value: new DSIRealInterval({ lowerBound: '0', upperBound: '1000', unit: '\\volt' }),
                            }),
                        ],
                    },
                }),
            ],
            codomain: {
                kind:       'codomain',
                attributes: { id: 'cod_attr_id', refId: ['param_1'] },
                quantities: [
                    new DCCPrimitiveQuantity({
                        value: new DSIReal({ value: '1000.0', unit: '\\volt' }),
                    }),
                ],
            },
        });

        const interleavedLocation = new DCCLocation({
            fields: [
                { kind: 'street',      value: 'Bundesallee' },
                { kind: 'streetNo',    value: '100' },
                { kind: 'further',     value: DCCRichContent.of('Building A') },
                { kind: 'street',      value: 'Campus Entrance North' },
                { kind: 'postCode',    value: '38116' },
                { kind: 'city',        value: 'Braunschweig' },
                { kind: 'countryCode', value: 'DE' },
                {
                    kind:  'positionCoordinates',
                    value: new DCCPositionCoordinates({
                        id:                       'coords_1',
                        positionCoordinateSystem: 'WGS84',
                        positionCoordinate1:      new DSIReal({ value: '52.2954', unit: '\\degree' }),
                        positionCoordinate2:      new DSIReal({ value: '10.4608', unit: '\\degree' }),
                        positionCoordinate3:      new DSIReal({ value: '82.5',    unit: '\\metre' }),
                    }),
                },
            ],
        });

        const foreignNs = 'https://vanaheimr.org/ns/audit';
        const customXmlBlock = new DCCXml({
            id:      'custom_xml_1',
            refType: ['audit_extension'],
            element: new DSIReal({ value: '42.0', unit: '\\volt', label: 'AuxChannel' }).toXml(),
        });

        const foreignCommentAst = createXmlElement(qname(foreignNs, 'auditRecord', 'aud'), {
            namespaceDeclarations: [{ prefix: 'aud', namespaceUri: foreignNs }],
            attributes:            [xmlAttribute('revision', '4', '', '')],
            children:              [
                xmlComment('sealed hardware log'),
                createXmlElement(qname(foreignNs, 'rawScript', 'aud'), {
                    children: [xmlText('a < b && c > d', true)],
                }),
            ],
        });

        const attributedMeasurands = {
            id:      'meas_container_1',
            refType: ['basic_measurands'],
            items:   [
                new DCCMeasurand({
                    id:          'meas_1',
                    name:        'DC Voltage',
                    informationSources: {
                        id:    'infosrc_container_1',
                        items: [new DCCInformationSource({ reference: 'IEC 61851-23', referenceID: '6.3', link: 'https://iec.ch' })],
                    },
                    measurandSpecifications: {
                        id:    'measspec_container_1',
                        items: [new DCCMeasurandSpecification({ name: 'Output Connector' })],
                    },
                }),
            ],
        };

        const attributedUncertainties = {
            id:      'unc_container_1',
            refId:   ['meas_1'],
            items:   [
                new DCCUncertainty({
                    name:    'Formula Uncertainty',
                    content: new DCCFormulaUncertainty({
                        formula:             DCCFormula.fromLatex('u = 10^{-4}'),
                        coverageFactor:      '2',
                        coverageProbability: 'NaN',
                    }),
                }),
                new DCCUncertainty({
                    name:    'Relative Uncertainty List',
                    content: new DCCRelativeUncertainty({
                        mode:                  'xmlList',
                        values:                ['0.01', '0.02'],
                        units:                 ['\\percent', '\\percent'],
                        coverageFactors:       ['2', '2'],
                        coverageProbabilities: ['0.95', 'NaN'],
                        distributions:         ['normal', 'normal'],
                    }),
                }),
            ],
        };

        const listUncertainties = {
            id:    'unc_container_2',
            refId: ['meas_1'],
            items: [
                new DCCUncertainty({
                    name:    'List Relative Uncertainty',
                    content: new DCCRelativeUncertainty({
                        value: '0.01',
                        unit:  '\\percent',
                    }),
                }),
            ],
        };
        const cert = new DigitalCalibrationCertificate({
            schemaVersion:  '3.4.0-rc.4',
            schemaLocation: DCCSchema.DEFAULT_SCHEMA_LOCATION,
            reportTitle:    new DCCText([{ lang: 'de', value: 'Kalibrierschein' }, { lang: 'en', value: 'Calibration Certificate' }], { id: 'title_1' }),
            administrativeData: new DCCAdministrativeData({
                dccSoftware:           [new DCCSoftware({ id: 'sw_1', name: '@vanaheimr/dcc', release: '0.2.0', type: 'library' })],
                refTypeDefinitions:    [
                    new DCCRefTypeDefinition({
                        name:      'Basic',
                        namespace: 'basic',
                        link:      'https://ptb.de/dcc/basic',
                        release:   '3.4.0',
                        procedure: 'SHA-256',
                        value:     'deadbeef',
                        refType:   ['basic_def'],
                    }),
                ],
                coreData:              new DCCCoreData({
                    countryCodeISO3166_1:      'DE',
                    usedLangCodeISO639_1:      ['de', 'en'],
                    mandatoryLangCodeISO639_1: ['de'],
                    uniqueIdentifier:          'DCC-FULL-MCBOR-2026',
                    identifications:           [new DCCIdentification({ issuer: 'calibrationLaboratory', value: 'ORD-99' })],
                    receiptDate:               '2026-12-18',
                    beginPerformanceDate:      '2026-12-19',
                    endPerformanceDate:        '2026-12-20',
                    performanceLocation:       new DCCPerformanceLocation({ value: 'laboratory', id: 'ploc_1' }),
                    issueDate:                 '2026-12-20',
                    reportAmendedSubstituted:  new DCCReportAmendedSubstituted({
                        id:                       'amend_1',
                        typeOfChange:             'substituted',
                        replacedUniqueIdentifier: 'DCC-FULL-MCBOR-2025',
                    }),
                    previousReport:            new DCCHash({
                        referral:        'Prev DCC',
                        referralID:      'DCC-FULL-MCBOR-2025',
                        procedure:       'SHA-256',
                        value:           '0123456789abcdef',
                        inValidityRange: true,
                        traceable:       true,
                    }),
                }),
                items:                 new DCCItemList({
                    id:    'items_root',
                    name:  'DUT Group',
                    items: [
                        new DCCItem({
                            id:              'dut_1',
                            name:            'HPC Charger',
                            equipmentClasses:[new DCCEquipmentClass({ reference: 'OIML R 46', classID: 'A' })],
                            manufacturer:    new DCCContactNotStrict({ name: 'ChargerCorp' }),
                            model:           'HPC-500',
                            identifications: [new DCCIdentification({ issuer: 'manufacturer', value: 'SN-500' })],
                            itemQuantities:  [
                                new DCCInstrumentQuantity({
                                    name:  'Max Voltage',
                                    value: new DSIReal({ value: '1000', unit: '\\volt' }),
                                }),
                            ],
                        }),
                    ],
                }),
                calibrationLaboratory: new DCCCalibrationLaboratory({
                    calibrationLaboratoryCode: 'D-K-00001',
                    contact:                   new DCCContact({ name: 'PTB', location: interleavedLocation }),
                    cryptElectronicSeal:       true,
                    cryptElectronicSignature:  true,
                    cryptElectronicTimeStamp:  false,
                }),
                respPersons:           [
                    new DCCRespPerson({
                        id:         'rp_1',
                        person:     { name: 'Erika Mustermann', eMail: 'erika@example.org' },
                        role:       'Lead Metrologist',
                        mainSigner: true,
                    }),
                ],
                customer:              new DCCContact({ name: 'GridFleet GmbH', location: { city: 'Berlin', countryCode: 'DE' } }),
                statements:            [
                    new DCCStatementMetaData({
                        id:                'stmt_1',
                        name:              'Multi-point Conformity',
                        validXMLList:      [true, true, false],
                        conformityXMLList: ['pass', 'pass', 'conditionalPass'],
                        period:            'P2Y',
                    }),
                ],
            }),
            measurementResults: new DCCMeasurementResultList({
                measurands: attributedMeasurands,
                measurementResults: [
                    new DCCMeasurementResult({
                        id:          'mr_1',
                        name:        'Voltage Test',
                        usedMethods: [new DCCUsedMethod({ name: 'Direct Comparison', norms: ['PTB-A 50.7'] })],
                        measuringEquipments: new DCCMeasuringEquipmentList({
                            items: [new DCCMeasuringEquipment({ name: 'Reference Divider', model: 'RD-1000' })],
                        }),
                        influenceConditions: [
                            new DCCInfluenceCondition({
                                name:   'Temperature',
                                status: 'beforeAdjustment',
                                data:   new DCCData([new DCCQuantity({ value: new DSIReal({ value: '23.0', unit: '\\degreecelsius' }) })]),
                            }),
                        ],
                        results: [
                            new DCCResult({
                                id:   'res_1',
                                name: 'Main Result',
                                data: new DCCData({
                                    id:            'data_1',
                                    uncertainties: attributedUncertainties,
                                    items:         [
                                        mathmlFormula,
                                        customXmlBlock,
                                        dataAttachment,
                                        new DCCList({
                                            id:              'list_1',
                                            listDimension:   1,
                                            dateTimeXMLList: ['2026-12-20T10:00:00Z', '2026-12-20T10:05:00Z'],
                                            uncertainties:   listUncertainties,
                                            items:           [
                                                new DCCQuantity({
                                                    id:    'qty_1',
                                                    index: 0,
                                                    value: new DSIReal({ value: '800.00', unit: '\\volt' }),
                                                }),
                                                new DCCQuantity({
                                                    id:    'qty_dep_rel',
                                                    value: new DSIReal({ value: '800.00', unit: '\\volt' }),
                                                    relativeUncertainty: {
                                                        kind: 'xmlList',
                                                        list: new DSIRealListXmlList({ values: ['0.01', '0.02'], units: ['\\percent'] }),
                                                    },
                                                }),
                                            ],
                                        }),
                                    ],
                                }),
                            }),
                        ],
                    }),
                ],
            }),
            comment: [
                foreignCommentAst,
            ],
            document: pdfDoc,
        });

        expect(cert.validate().errors).toEqual([]);

        const mcbor = assertLosslessRoundTrip(cert);

        // Also verify lossless round-trip of unbundled MathML and custom XML namespaces inside <dcc:mathml> and <dcc:xml>
        const unbundledMathAndCustomCert = buildCertificateWithDataItems([
            new DCCFormula({
                expression: {
                    kind:   'mathml',
                    mathml: new DCCXml({
                        element: createXmlElement(qname(mathmlNs, 'math', 'm'), {
                            namespaceDeclarations: [{ prefix: 'm', namespaceUri: mathmlNs }],
                            children:              [textElement(mathmlNs, 'mi', 'm', 'x')],
                        }),
                    }),
                },
            }),
            new DCCXml({ element: foreignCommentAst }),
        ]);
        assertLosslessRoundTrip(unbundledMathAndCustomCert);

        // Binary mCBOR is strictly smaller than canonical XML (especially raw bstr vs Base64 + tags)
        const canonicalBytes = new TextEncoder().encode(cert.toCanonicalXmlString());
        expect(mcbor.length).toBeLessThan(canonicalBytes.length);

        const decoded = DigitalCalibrationCertificate.fromMcborBytes(mcbor);
        expect(decoded.administrativeData.calibrationLaboratory.contact.location.fields.map(f => f.kind)).toEqual([
            'street',
            'streetNo',
            'further',
            'street',
            'postCode',
            'city',
            'countryCode',
            'positionCoordinates',
        ]);
        expect(decoded.document?.toBytes()).toEqual(binaryPayload);
    });

    it('transports single, dual-hybrid, and composite XMLDSig signatures across mCBOR with 0 bytes of duplicated XML payload', async () => {
        const baseCert = DigitalCalibrationCertificate.parse(MINIMAL_DCC_XML);

        const p256Key      = await DCCKey.generateKey('p256');
        const mldsaKey     = await DCCKey.generateKey('ml-dsa-65');
        const compositeKey = await DCCKey.generateKey(CompositeMLDsaAlgorithm.MLDSA44_WITH_ED25519);

        // 1. Single classical XMLDSig signature
        const singleSignedXml   = await baseCert.signToXmlString({ signingKey: p256Key });
        const singleParsed      = DigitalCalibrationCertificate.parse(singleSignedXml);
        const singleMcbor       = singleParsed.toMcborBytes();
        const singleRestored    = DigitalCalibrationCertificate.fromMcborBytes(singleMcbor);
        const singleRestoredXml = singleRestored.toCanonicalXmlString();

        expect(singleRestoredXml).toBe(singleSignedXml);
        const singleVerify = await DCCXmlSignature.verify(singleRestoredXml, { trustedKeys: [p256Key] });
        expect(singleVerify).toMatchObject({ allValid: true, signatures: ['p256'] });

        // 2. Dual-hybrid XMLDSig co-signatures (P-256 + ML-DSA-65)
        const hybridSignedXml   = await baseCert.signHybridDualToXmlString(p256Key, mldsaKey);
        const hybridParsed      = DigitalCalibrationCertificate.parse(hybridSignedXml);
        const hybridMcbor       = hybridParsed.toMcborBytes();
        const hybridRestored    = DigitalCalibrationCertificate.fromMcborBytes(hybridMcbor);
        const hybridRestoredXml = hybridRestored.toCanonicalXmlString();

        expect(hybridRestoredXml).toBe(hybridSignedXml);
        const hybridVerify = await DCCXmlSignature.verify(hybridRestoredXml, {
            trustedKeys: [p256Key, mldsaKey],
            policy:      DCCSignaturePolicy.RequireHybrid,
        });
        expect(hybridVerify).toMatchObject({
            allValid:           true,
            isHybridProtected:  true,
            isQuantumResistant: true,
            signatures:         ['p256', 'ml-dsa-65'],
        });

        // 3. Atomic RFC 10073 composite XMLDSig signature
        const compSignedXml   = await baseCert.signToXmlString({ signingKey: compositeKey });
        const compParsed      = DigitalCalibrationCertificate.parse(compSignedXml);
        const compMcbor       = compParsed.toMcborBytes();
        const compRestored    = DigitalCalibrationCertificate.fromMcborBytes(compMcbor);
        const compRestoredXml = compRestored.toCanonicalXmlString();

        expect(compRestoredXml).toBe(compSignedXml);
        const compVerify = await DCCXmlSignature.verify(compRestoredXml, {
            trustedKeys: [compositeKey],
            policy:      DCCSignaturePolicy.RequireHybrid,
        });
        expect(compVerify).toMatchObject({
            allValid:           true,
            isHybridProtected:  true,
            isQuantumResistant: true,
            signatures:         ['mldsa44-ed25519-sha512'],
        });
    }, 30000);

    it('rejects non-canonical pretty-printed signed XML unless stripNonCanonicalXmlSignatures is true', async () => {
        const key = await DCCKey.generateKey('ed25519');
        // Sign pretty-printed MINIMAL_DCC_XML directly (contains indentation and leading XML comment)
        const nonCanonicalSigned = await DCCXmlSignature.sign(MINIMAL_DCC_XML, { signingKey: key });
        const parsed             = DigitalCalibrationCertificate.parse(nonCanonicalSigned);

        expect(parsed.isSignedXmlCanonical()).toBe(false);

        let caught: unknown;
        try {
            parsed.toMcborBytes();
        } catch (err) {
            caught = err;
        }
        expect(caught).toBeInstanceOf(DCCXmlError);
        expect((caught as DCCXmlError).code).toBe('ERR_NON_CANONICAL_SIGNED_XML');

        const strippedBytes = parsed.toMcborBytes({ stripNonCanonicalXmlSignatures: true });
        const restored      = DigitalCalibrationCertificate.fromMcborBytes(strippedBytes);
        expect(restored.signatures).toBeUndefined();
        expect(restored.xmlSignatures).toBeUndefined();
    });

});

describe('mCBOR-DCC Phase 3: Native COSE_Sign (Tag 98) Multi-Signatures (DCCMcborSignature)', () => {

    it('signs and verifies single, dual-hybrid, and incremental co-signed mCBOR-DCC documents', async () => {
        const cert = buildCertificateWithDataItems([
            new DCCQuantity({
                id:    'qty_eichrecht',
                value: new DSIReal({ value: '50.000', unit: '\\kilo\\watt\\hour' }),
            }),
        ]);

        const p256Key  = await DCCKey.generateKey('p256');
        const mldsaKey = await DCCKey.generateKey('ml-dsa-65');

        // 1. Single signature with kid and embedded key verification
        const singleSigned = await cert.signToMcborBytes({
            signingKey: p256Key,
            kid:        'lab-key-2026-01',
        });
        // Leading COSE_Sign Tag 98 = 0xD8 0x62
        expect(singleSigned[0]).toBe(0xd8);
        expect(singleSigned[1]).toBe(0x62);

        // Without trustedKeys or importEmbeddedKey -> fails
        expect((await DCCMcborSignature.verify(singleSigned)).allValid).toBe(false);

        // With trustedKeys -> succeeds
        const singleRes = await DCCMcborSignature.verify(singleSigned, { trustedKeys: [p256Key] });
        expect(singleRes).toMatchObject({
            allValid:           true,
            isHybridProtected:  false,
            isQuantumResistant: false,
            signatures:         ['p256'],
            errors:             [],
        });
        expect(singleRes.certificate?.toCanonicalXmlString()).toBe(cert.toCanonicalXmlString());

        // With explicit importEmbeddedKey -> succeeds
        const embeddedRes = await DCCMcborSignature.verify(singleSigned, {
            importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo,
        });
        expect(embeddedRes.allValid).toBe(true);

        // parseAuto unwraps signed COSE_Sign Tag 98 seamlessly
        expect(DigitalCalibrationCertificate.parseAuto(singleSigned).toCanonicalXmlString()).toBe(cert.toCanonicalXmlString());

        // Co-signing without allowCoSigning: true -> rejected
        await expect(DCCMcborSignature.sign(singleSigned, { signingKey: mldsaKey })).rejects.toThrow(DCCMcborError);

        // 2. Incremental co-signing with allowCoSigning: true
        const coSigned = await DCCMcborSignature.sign(singleSigned, {
            signingKey:     mldsaKey,
            allowCoSigning: true,
            kid:            Uint8Array.of(0x01, 0x02),
        });
        const coVerify = await DCCMcborSignature.verify(coSigned, {
            trustedKeys: [p256Key, mldsaKey],
            policy:      DCCSignaturePolicy.RequireHybrid,
        });
        expect(coVerify).toMatchObject({
            allValid:           true,
            isHybridProtected:  true,
            isQuantumResistant: true,
            signatures:         ['p256', 'ml-dsa-65'],
        });

        // 3. Direct signHybridDualToMcborBytes convenience method (plus validateSchema: true)
        const dualHybrid = await cert.signHybridDualToMcborBytes(p256Key, mldsaKey);
        const dualVerify = await DCCMcborSignature.verify(dualHybrid, {
            trustedKeys:    [p256Key, mldsaKey],
            policy:         DCCSignaturePolicy.RequireHybrid,
            validateSchema: true,
        });
        expect(dualVerify.allValid).toBe(true);
        expect(dualVerify.isHybridProtected).toBe(true);

        await expect(cert.signHybridDualToMcborBytes(mldsaKey, p256Key)).rejects.toThrow();
    }, 30000);

    it.each([
        ['ed25519', false, false],
        ['ed448', false, false],
        ['sha256-rsa-MGF1', false, false],
        ['ml-dsa-44', true, false],
        ['slh-dsa-sha2-128f', true, false],
        [CompositeMLDsaAlgorithm.MLDSA44_WITH_ED25519, true, true],
    ] as const)(
        'signs and verifies %s (quantum=%s, hybrid=%s) via both trustedKeys and importEmbeddedKey',
        async (alg, expectedPq, expectedHybrid) => {
            const cert = DigitalCalibrationCertificate.parse(MINIMAL_DCC_XML);
            const key  = await DCCKey.generateKey(alg);
            const pub  = await DCCKey.importSubjectPublicKeyInfo(alg, key.exportSubjectPublicKeyInfo());

            const signed = await DCCMcborSignature.sign(cert.toMcborBytes(), { signingKey: key });

            const verifiedTrusted = await DCCMcborSignature.verify(signed, {
                trustedKeys: [pub],
                policy:      expectedHybrid
                    ? DCCSignaturePolicy.RequireHybrid
                    : (expectedPq ? DCCSignaturePolicy.RequirePostQuantum : DCCSignaturePolicy.RequireAllPresentValid),
            });
            expect(verifiedTrusted).toMatchObject({
                allValid:           true,
                isQuantumResistant: expectedPq,
                isHybridProtected:  expectedHybrid,
                signatures:         [alg],
            });

            const verifiedEmbedded = await DCCMcborSignature.verify(signed, {
                importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo,
            });
            expect(verifiedEmbedded.allValid).toBe(true);
            expect(verifiedEmbedded.signatures).toEqual([alg]);
        },
        30000,
    );

    it('disambiguates Ed25519 and Ed448 co-signatures sharing COSE alg -8, accepts provisional -58 for mldsa44-ed25519-sha512, and supports x5chain (33) + outer Tag 55799', async () => {
        const cert   = DigitalCalibrationCertificate.parse(MINIMAL_DCC_XML);
        const ed255  = await DCCKey.generateKey('ed25519');
        const ed448K = await DCCKey.generateKey('ed448');

        // Both Ed25519 and Ed448 in the same COSE_Sign envelope
        const bothEd = await DCCMcborSignature.signMulti(cert, [ed255, ed448K]);
        const resEd  = await DCCMcborSignature.verify(bothEd, { trustedKeys: [ed448K, ed255] });
        expect(resEd).toMatchObject({
            allValid:   true,
            signatures: ['ed25519', 'ed448'],
        });

        // Optional outer Self-Described CBOR Tag 55799 wrapping Tag 98
        const outerTagged = encode(cbor.tag(SELF_DESCRIBED_CBOR_TAG, decode(bothEd, { strict: true })));
        expect((await DCCMcborSignature.verify(outerTagged, { trustedKeys: [ed255, ed448K] })).allValid).toBe(true);
        expect(DigitalCalibrationCertificate.parseAuto(outerTagged).toCanonicalXmlString()).toBe(cert.toCanonicalXmlString());

        // Provisional integer -58 interoperability for mldsa44-ed25519-sha512
        const compKey       = await DCCKey.generateKey(CompositeMLDsaAlgorithm.MLDSA44_WITH_ED25519);
        const bodyProtected = encode(cbor.map([[cbor.int(3), cbor.text(MCBOR_DCC_MEDIA_TYPE)]]));
        const signProtected = encode(cbor.map([[cbor.int(1), cbor.int(-58)]]));
        const payloadBytes  = cert.toMcborBytes();
        const sigStruct     = encode(
            cbor.array([
                cbor.text('Signature'),
                cbor.bytes(bodyProtected),
                cbor.bytes(signProtected),
                cbor.bytes(new Uint8Array()),
                cbor.bytes(payloadBytes),
            ]),
        );
        const sigBytes = await compKey.sign(sigStruct);
        const provisionalCose = encode(
            cbor.tag(
                COSE_SIGN_TAG,
                cbor.array([
                    cbor.bytes(bodyProtected),
                    cbor.map([]),
                    cbor.bytes(payloadBytes),
                    cbor.array([
                        cbor.array([
                            cbor.bytes(signProtected),
                            cbor.map([[cbor.text('spki'), cbor.bytes(compKey.exportSubjectPublicKeyInfo())]]),
                            cbor.bytes(sigBytes),
                        ]),
                    ]),
                ]),
            ),
        );
        const provVerify = await DCCMcborSignature.verify(provisionalCose, {
            trustedKeys: [compKey],
            policy:      DCCSignaturePolicy.RequireHybrid,
        });
        expect(provVerify).toMatchObject({
            allValid:          true,
            isHybridProtected: true,
            signatures:        ['mldsa44-ed25519-sha512'],
        });

        // x5chain (33) SPKI extraction test using a real DER X.509 certificate
        const p256Root = rootCertificates
            .map(pem => new X509Certificate(pem))
            .find(c => c.publicKey.asymmetricKeyDetails?.namedCurve === 'prime256v1');
        if (p256Root !== undefined) {
            const p256Signer = await DCCKey.generateKey('p256');
            const withCertHeader = await DCCMcborSignature.sign(cert, {
                signingKey:     p256Signer,
                includeSpki:    false,
                certificateDer: new Uint8Array(p256Root.raw),
            });
            // Root cert SPKI != p256Signer SPKI, so embedded X.509 cert key AND trusted-key verification reject spoofed x5chain
            const mismatchVerify = await DCCMcborSignature.verify(withCertHeader, {
                importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo,
            });
            expect(mismatchVerify.allValid).toBe(false);
            const spoofedTrustedVerify = await DCCMcborSignature.verify(withCertHeader, {
                trustedKeys: [p256Signer],
            });
            expect(spoofedTrustedVerify.allValid).toBe(false);
            expect(spoofedTrustedVerify.errors[0]).toContain('x5chain');

            // When BOTH "spki" (includeSpki: true) AND x5chain (33) are present, mismatched leaf SPKI MUST also be rejected
            const bothMismatched = await DCCMcborSignature.sign(cert, {
                signingKey:     p256Signer,
                includeSpki:    true,
                certificateDer: new Uint8Array(p256Root.raw),
            });
            const bothMismatchEmbedded = await DCCMcborSignature.verify(bothMismatched, {
                importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo,
            });
            expect(bothMismatchEmbedded.allValid).toBe(false);
            expect(bothMismatchEmbedded.errors[0]).toContain('x5chain');
            const bothMismatchTrusted = await DCCMcborSignature.verify(bothMismatched, {
                trustedKeys: [p256Signer],
            });
            expect(bothMismatchTrusted.allValid).toBe(false);
            expect(bothMismatchTrusted.errors[0]).toContain('x5chain');
        }
    });

    it('detects wrong keys, tampered Tag 44252 readings, tampered decimal scale, stripped hybrid signatures, unprotected alg, and non-deterministic CBOR', async () => {
        const cert = buildCertificateWithDataItems([
            new DCCQuantity({
                id:    'qty_voltage',
                value: new DSIReal({ value: '800.00', unit: '\\volt' }),
            }),
        ]);

        const classicalKey = await DCCKey.generateKey('p256');
        const wrongKey     = await DCCKey.generateKey('p256');
        const pqKey        = await DCCKey.generateKey('ml-dsa-44');

        const signedHybrid = await cert.signHybridDualToMcborBytes(classicalKey, pqKey);

        // 1. Wrong verification key
        const wrongRes = await DCCMcborSignature.verify(signedHybrid, { trustedKeys: [wrongKey, pqKey] });
        expect(wrongRes.allValid).toBe(false);

        // Helper to unpack COSE_Sign Tag 98 tuple
        const rootTag = decode(signedHybrid, { strict: true });
        if (rootTag.type !== 'tag' || rootTag.value.type !== 'array') {
            throw new Error('Unexpected COSE_Sign test fixture');
        }
        const [bodyProt, bodyUnprot, payloadItem, sigsItem] = rootTag.value.items;
        if (bodyProt?.type !== 'bytes' || bodyUnprot?.type !== 'map' || payloadItem?.type !== 'bytes' || sigsItem?.type !== 'array') {
            throw new Error('Unexpected COSE_Sign items');
        }

        // 2. Tampered Tag 44252 reading value (800.00 -> 800.01) inside payload
        const tamperedValuePayload = buildCertificateWithDataItems([
            new DCCQuantity({
                id:    'qty_voltage',
                value: new DSIReal({ value: '800.01', unit: '\\volt' }),
            }),
        ]).toMcborBytes();
        const tamperedValueCose = encode(
            cbor.tag(COSE_SIGN_TAG, cbor.array([bodyProt, bodyUnprot, cbor.bytes(tamperedValuePayload), sigsItem])),
        );
        expect((await DCCMcborSignature.verify(tamperedValueCose, { trustedKeys: [classicalKey, pqKey] })).allValid).toBe(false);

        // 3. Tampered decimal scale (800.00 -> 800.0) inside payload
        const tamperedScalePayload = buildCertificateWithDataItems([
            new DCCQuantity({
                id:    'qty_voltage',
                value: new DSIReal({ value: '800.0', unit: '\\volt' }),
            }),
        ]).toMcborBytes();
        const tamperedScaleCose = encode(
            cbor.tag(COSE_SIGN_TAG, cbor.array([bodyProt, bodyUnprot, cbor.bytes(tamperedScalePayload), sigsItem])),
        );
        expect((await DCCMcborSignature.verify(tamperedScaleCose, { trustedKeys: [classicalKey, pqKey] })).allValid).toBe(false);

        // 4. Downgrade / stripped PQ co-signature fails RequireHybrid and RequirePostQuantum
        const firstSigOnly = sigsItem.items[0];
        if (firstSigOnly === undefined) {
            throw new Error('Missing first signature');
        }
        const strippedPqCose = encode(
            cbor.tag(COSE_SIGN_TAG, cbor.array([bodyProt, bodyUnprot, payloadItem, cbor.array([firstSigOnly])])),
        );
        expect((await DCCMcborSignature.verify(strippedPqCose, {
            trustedKeys: [classicalKey, pqKey],
            policy:      DCCSignaturePolicy.RequireHybrid,
        })).allValid).toBe(false);
        expect((await DCCMcborSignature.verify(strippedPqCose, {
            trustedKeys: [classicalKey, pqKey],
            policy:      DCCSignaturePolicy.RequirePostQuantum,
        })).allValid).toBe(false);

        // 5. alg (1) placed in unprotected header MUST be rejected
        if (firstSigOnly.type !== 'array') {
            throw new Error('Expected signature array');
        }
        const [sProt, , sBytes] = firstSigOnly.items;
        if (sProt === undefined || sBytes === undefined) {
            throw new Error('Missing signature fields');
        }
        const unprotAlgSig = cbor.array([
            sProt,
            cbor.map([[cbor.int(1), cbor.int(-7)]]),
            sBytes,
        ]);
        const unprotAlgCose = encode(
            cbor.tag(COSE_SIGN_TAG, cbor.array([bodyProt, bodyUnprot, payloadItem, cbor.array([unprotAlgSig])])),
        );
        const unprotAlgVerify = await DCCMcborSignature.verify(unprotAlgCose, { trustedKeys: [classicalKey] });
        expect(unprotAlgVerify.allValid).toBe(false);

        // 6. Non-deterministic CBOR rejection:
        //    a) Non-shortest tag encoding for Tag 98: 0xD9 0x00 0x62 (2-byte uint 98 instead of 1-byte 0xD8 0x62)
        const nonShortestTag98 = new Uint8Array(signedHybrid.length + 1);
        nonShortestTag98[0] = 0xd9;
        nonShortestTag98[1] = 0x00;
        nonShortestTag98[2] = 0x62;
        nonShortestTag98.set(signedHybrid.subarray(2), 3);
        expect((await DCCMcborSignature.verify(nonShortestTag98, { trustedKeys: [classicalKey, pqKey] })).allValid).toBe(false);

        //    b) Unsorted map keys in unsigned mCBOR-DCC rejected by DigitalCalibrationCertificate.fromMcborBytes
        const validUnsignedAst = decode(cert.toMcborBytes(), { strict: true });
        if (validUnsignedAst.type !== 'tag' || validUnsignedAst.value.type !== 'map') {
            throw new Error('Expected Tag 55799 map');
        }
        const reversedMapAst: CborValue = cbor.tag(
            SELF_DESCRIBED_CBOR_TAG,
            cbor.map([...validUnsignedAst.value.entries].reverse()),
        );
        const nonDeterministicUnsigned = encode(reversedMapAst, { mapKeys: 'preserve' });
        expect(() => DigitalCalibrationCertificate.fromMcborBytes(nonDeterministicUnsigned)).toThrow(DCCMcborError);
    }, 30000);

});
