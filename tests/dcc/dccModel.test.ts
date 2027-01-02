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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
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
    DCCMeasurand,
    DCCMeasurandSpecification,
    DCCMeasurementResult,
    DCCMeasurementResultList,
    DCCMeasuringEquipment,
    DCCMeasuringEquipmentList,
    DCCModelError,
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
    DCCSoftware,
    DCCStatementMetaData,
    DCCText,
    DCCUncertainty,
    DCCUsedMethod,
    DCCVariable,
    DCCXml,
    DSIExpandedMU,
    DSIHybrid,
    DSIList,
    DSIQuantityKindPid,
    DSIReal,
    DSIRealInterval,
    DSIRealList,
    DSIRealListXmlList,
    DSIStandardMU,
    DSIUnitPid,
    DigitalCalibrationCertificate,
    createXmlElement,
    parseXml,
    qname,
    textElement,
} from '../../src/index.js';

const MINIMAL_DCC_PATH = resolve(import.meta.dirname, '../assets/minimal_v3.4.0.xml');

describe('DigitalCalibrationCertificate v3.4.0 domain model', () => {

    it('parses minimal_v3.4.0.xml, round-trips deterministically, and validates against XSD', () => {
        const xmlText = readFileSync(MINIMAL_DCC_PATH, 'utf8');
        const cert    = DigitalCalibrationCertificate.parse(xmlText);

        expect(cert.schemaVersion).toBe('3.4.0-rc.4');
        expect(cert.administrativeData.coreData.countryCodeISO3166_1).toBe('DE');
        expect(cert.administrativeData.coreData.uniqueIdentifier).toBe('ID');
        expect(cert.administrativeData.coreData.performanceLocation.value).toBe('laboratory');
        expect(cert.administrativeData.items.items[0]?.name.text()).toBe('Item');
        expect(cert.administrativeData.customer.location.city).toBe('City');

        const validation = cert.validate();
        expect(validation.errors).toEqual([]);
        expect(validation.isValid).toBe(true);

        const serialized = cert.toXmlString();
        const reparsed   = DigitalCalibrationCertificate.parse(serialized);
        expect(reparsed.toXmlString()).toBe(serialized);
    });

    it('parses <dcc:administrativeData> regardless of xs:all child order and emits canonical order', () => {
        const reorderedXml = `<?xml version="1.0" encoding="UTF-8"?>
<dcc:digitalCalibrationCertificate xmlns:dcc="https://ptb.de/dcc" schemaVersion="3.4.0-rc.4">
  <dcc:administrativeData>
    <dcc:customer>
      <dcc:name><dcc:content>EV Fleet GmbH</dcc:content></dcc:name>
      <dcc:location><dcc:city>Jena</dcc:city><dcc:countryCode>DE</dcc:countryCode></dcc:location>
    </dcc:customer>
    <dcc:respPersons>
      <dcc:respPerson>
        <dcc:person><dcc:name><dcc:content>Dr. Erika Mustermann</dcc:content></dcc:name></dcc:person>
        <dcc:mainSigner>true</dcc:mainSigner>
      </dcc:respPerson>
    </dcc:respPersons>
    <dcc:calibrationLaboratory>
      <dcc:contact>
        <dcc:name><dcc:content>PTB Metrology Lab</dcc:content></dcc:name>
        <dcc:location><dcc:city>Braunschweig</dcc:city></dcc:location>
      </dcc:contact>
    </dcc:calibrationLaboratory>
    <dcc:items>
      <dcc:item>
        <dcc:name><dcc:content>DC Fast Charger</dcc:content></dcc:name>
        <dcc:identifications>
          <dcc:identification>
            <dcc:issuer>manufacturer</dcc:issuer>
            <dcc:value>SN-2026-001</dcc:value>
          </dcc:identification>
        </dcc:identifications>
      </dcc:item>
    </dcc:items>
    <dcc:dccSoftware>
      <dcc:software>
        <dcc:name><dcc:content>@vanaheimr/dcc</dcc:content></dcc:name>
        <dcc:release>0.1.0</dcc:release>
      </dcc:software>
    </dcc:dccSoftware>
    <dcc:coreData>
      <dcc:countryCodeISO3166_1>DE</dcc:countryCodeISO3166_1>
      <dcc:usedLangCodeISO639_1>de</dcc:usedLangCodeISO639_1>
      <dcc:usedLangCodeISO639_1>en</dcc:usedLangCodeISO639_1>
      <dcc:mandatoryLangCodeISO639_1>de</dcc:mandatoryLangCodeISO639_1>
      <dcc:uniqueIdentifier>DCC-PTB-2026-0001</dcc:uniqueIdentifier>
      <dcc:beginPerformanceDate>2026-12-01</dcc:beginPerformanceDate>
      <dcc:endPerformanceDate>2026-12-02</dcc:endPerformanceDate>
      <dcc:performanceLocation>customer</dcc:performanceLocation>
    </dcc:coreData>
  </dcc:administrativeData>
  <dcc:measurementResults>
    <dcc:measurementResult>
      <dcc:name><dcc:content>Result</dcc:content></dcc:name>
      <dcc:results>
        <dcc:result>
          <dcc:name><dcc:content>R1</dcc:content></dcc:name>
          <dcc:data><dcc:text><dcc:content>OK</dcc:content></dcc:text></dcc:data>
        </dcc:result>
      </dcc:results>
    </dcc:measurementResult>
  </dcc:measurementResults>
</dcc:digitalCalibrationCertificate>`;

        const cert = DigitalCalibrationCertificate.parse(reorderedXml);
        expect(cert.mainSigner?.person.name.text()).toBe('Dr. Erika Mustermann');
        expect(cert.validate().isValid).toBe(true);

        const out = cert.toXmlString();
        expect(out.indexOf('<dcc:dccSoftware>')).toBeLessThan(out.indexOf('<dcc:coreData>'));
        expect(out.indexOf('<dcc:coreData>')).toBeLessThan(out.indexOf('<dcc:customer>'));
    });

    it('builds, validates, and round-trips a comprehensive DCC v3.4.0 certificate with all 5 sections and XMLDSig', () => {
        const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x37]);
        const embeddedDoc = DCCByteData.fromBytes(pdfBytes, {
            id:          'doc_pdf',
            name:        { de: 'Kalibrierschein PDF', en: 'Calibration Certificate PDF' },
            description: 'Human-readable ISO/IEC 17025 report',
            fileName:    'certificate.pdf',
            mimeType:    'application/pdf',
        });
        expect(Array.from(embeddedDoc.toBytes())).toEqual(Array.from(pdfBytes));

        const labCoords = new DCCPositionCoordinates({
            positionCoordinateSystem: 'WGS84',
            reference:                'EPSG:4326',
            declaration:              'Laboratory GPS reference point',
            positionCoordinate1:      new DSIReal({ value: '52.2954', unit: '\\degree' }),
            positionCoordinate2:      new DSIReal({ value: '10.4608', unit: '\\degree' }),
            positionCoordinate3:      new DSIReal({ value: '82.5',    unit: '\\metre'  }),
            link:                     'https://epsg.io/4326',
        });

        const prevReport = new DCCHash({
            referral:        'Previous Calibration Certificate',
            referralID:      'DCC-2024-9988',
            procedure:       'SHA-256',
            value:           'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
            description:     'Initial factory calibration',
            inValidityRange: true,
            traceable:       true,
            linkedReport:    new DCCHash({
                referral:   'Root Reference Standard',
                referralID: 'PTB-STD-2023-01',
                procedure:  'SHA-256',
                value:      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
            }),
        });

        const dcMeterSubItem = new DCCItem({
            id:               'item_dc_meter',
            name:             { de: 'DC-Zähler', en: 'DC Energy Meter' },
            equipmentClasses: [
                new DCCEquipmentClass({
                    reference: 'OIML R 46',
                    classID:   'Class-B',
                    link:      'https://www.oiml.org/',
                }),
            ],
            installedSoftwares: [
                new DCCSoftware({
                    name:    'Meter Firmware',
                    release: '4.2.1-signed',
                    type:    'firmware',
                }),
            ],
            manufacturer: new DCCContactNotStrict({
                name: 'MeterTech GmbH',
                link: 'https://example.org/metertech',
            }),
            model: 'MT-DC-1000',
            identifications: [
                new DCCIdentification({
                    issuer:  'manufacturer',
                    value:   'MT-SN-884422',
                    name:    'Serial Number',
                    refType: 'basic_serialNumber',
                }),
            ],
            itemQuantities: [
                new DCCInstrumentQuantity({
                    name:  'Nominal Maximum Voltage',
                    value: new DSIReal({ value: '1000', unit: '\\volt' }),
                    index: 0,
                    metaDataList: [
                        new DCCStatementMetaData({
                            name:       'Rated Insulation',
                            convention: 'IEC 62052-11',
                            valid:      true,
                        }),
                    ],
                }),
            ],
        });

        const mainChargerItem = new DCCItem({
            id:          'item_charger',
            name:        { de: 'HPC-Ladesäule 400 kW', en: 'HPC Charging Station 400 kW' },
            description: { de: 'Eichrechtskonforme DC-Schnellladesäule', en: 'Legal-metrology DC fast charger' },
            owner:       new DCCContact({
                name:     'GraphDefined Operator GmbH',
                eMail:    'ops@graphdefined.com',
                location: { street: 'Biberweg', streetNo: '28', postCode: '07749', city: 'Jena', countryCode: 'DE' },
            }),
            identifications: [
                new DCCIdentification({
                    issuer: 'manufacturer',
                    value:  'HPC-2026-400-77',
                    name:   'Charger Serial Number',
                }),
            ],
            subItems: new DCCItemList({
                id:    'subitems_charger',
                name:  'Calibrated Metering Subsystems',
                items: [dcMeterSubItem],
            }),
        });

        const admin = new DCCAdministrativeData({
            dccSoftware: [
                new DCCSoftware({
                    name:        '@vanaheimr/dcc',
                    release:     '0.1.0',
                    type:        'library',
                    description: 'TypeScript PTB DCC v3.4.0 implementation',
                }),
            ],
            refTypeDefinitions: [
                new DCCRefTypeDefinition({
                    name:        'Basic Metrology RefTypes',
                    description: 'PTB basic refType vocabulary',
                    namespace:   'basic',
                    link:        'https://ptb.de/dcc/refTypes/basic',
                    release:     '3.4.0',
                    value:       'abcdef0123456789',
                    procedure:   'SHA-256',
                    refType:     'basic_refTypeDefinition',
                }),
            ],
            coreData: new DCCCoreData({
                countryCodeISO3166_1:      'DE',
                usedLangCodeISO639_1:      ['de', 'en'],
                mandatoryLangCodeISO639_1: ['de'],
                uniqueIdentifier:          'DCC-DE-2026-EICHRECHT-0042',
                identifications:           [
                    new DCCIdentification({
                        issuer: 'calibrationLaboratory',
                        value:  'LAB-ORDER-2026-42',
                    }),
                ],
                receiptDate:               '2026-12-10',
                beginPerformanceDate:      '2026-12-15',
                endPerformanceDate:        '2026-12-16',
                performanceLocation:       new DCCPerformanceLocation({
                    value:   'laboratory',
                    refType: 'basic_performanceLocation',
                }),
                issueDate:                 '2026-12-19',
                reportAmendedSubstituted:  new DCCReportAmendedSubstituted({
                    typeOfChange:             'amended',
                    replacedUniqueIdentifier: 'DCC-DE-2026-EICHRECHT-0041',
                }),
                previousReport:            prevReport,
            }),
            items: [mainChargerItem],
            calibrationLaboratory: new DCCCalibrationLaboratory({
                calibrationLaboratoryCode: 'D-K-15000-01-00',
                contact: new DCCContact({
                    name:     'GraphDefined Metrology Test Lab',
                    eMail:    'lab@graphdefined.com',
                    phone:    '+49-3641-000000',
                    link:     'https://www.graphdefined.com',
                    location: new DCCLocation({
                        street:              'Bundesallee',
                        streetNo:            '100',
                        postCode:            '38116',
                        city:                'Braunschweig',
                        state:               'Niedersachsen',
                        countryCode:         'DE',
                        further:             'Building B, High-Power DC Hall',
                        positionCoordinates: labCoords,
                    }),
                }),
                cryptElectronicSeal:      true,
                cryptElectronicSignature: true,
                cryptElectronicTimeStamp: true,
            }),
            respPersons: [
                new DCCRespPerson({
                    id:                       'signer_1',
                    person:                   { name: 'Dipl.-Ing. Karl Kalibrierer', eMail: 'karl@graphdefined.com' },
                    role:                     'Head of DC Metrology',
                    mainSigner:               true,
                    cryptElectronicSignature: true,
                }),
            ],
            customer: {
                name:     'ChargeNetwork Europe SE',
                location: { street: 'Alexanderplatz', streetNo: '1', postCode: '10178', city: 'Berlin', countryCode: 'DE' },
            },
            statements: [
                new DCCStatementMetaData({
                    id:                  'stmt_conformity',
                    name:                { de: 'Konformitätsaussage', en: 'Conformity Statement' },
                    countryCodesISO3166: ['DE'],
                    convention:          'REA-6-A / MessEV Anlage 2',
                    traceable:           true,
                    norms:               ['EN 50470-1', 'VDE-AR-E 2418-3-100'],
                    references:          ['PTB-A 20.1'],
                    links:               ['https://www.ptb.de'],
                    declaration:         { de: 'Messgerät hält die Verkehrsfehlergrenzen ein.', en: 'Meter complies with MPE.' },
                    valid:               true,
                    date:                '2026-12-19',
                    period:              'P2Y',
                    conformity:          'pass',
                    refType:             'basic_conformity',
                }),
            ],
        });

        const energyMeasurand = new DCCMeasurand({
            id:          'meas_dc_energy',
            name:        { de: 'Abgegebene DC-Energie', en: 'Delivered DC Energy' },
            description: 'Transferred DC electrical energy at cable connector point',
            informationSources: [
                new DCCInformationSource({
                    reference:   'IEC 61851-23',
                    referenceID: 'Clause-6.3.1',
                    link:        'https://webstore.iec.ch/',
                }),
            ],
            measurandSpecifications: [
                new DCCMeasurandSpecification({
                    name: 'Connector Output Point',
                    informationSources: [
                        new DCCInformationSource({ reference: 'PTB-A 50.7' }),
                    ],
                }),
            ],
        });

        const linearFormula = DCCFormula.fromLatex('E = U \\cdot I \\cdot t - R_{\\mathrm{cable}} \\cdot I^2 \\cdot t', {
            id:         'fml_cable_loss',
            parameters: [
                new DCCPrimitiveQuantity({
                    name:  'Cable Resistance',
                    value: new DSIReal({
                        value:       '0.00250',
                        unit:        '\\ohm',
                        uncertainty: new DSIStandardMU({ valueStandardMU: '0.00005', distribution: 'normal' }),
                    }),
                }),
            ],
            variables: [
                new DCCVariable({
                    name:                 'DC Current',
                    inputQuantityRefList: new DCCRefList({ refs: ['qty_current_ref'] }),
                    domain:               '\\ampere',
                }),
                new DCCVariable({
                    name:   'Operating Voltage Window',
                    domain: {
                        kind:       'domain',
                        quantities: [
                            new DCCPrimitiveQuantity({
                                value: new DSIRealInterval({ lowerBound: '150', upperBound: '1000', unit: '\\volt' }),
                            }),
                        ],
                    },
                }),
            ],
            codomain: '\\joule',
        });

        const energyHybrid = new DSIHybrid([
            new DSIReal({
                value:        '72000000',
                unit:         '\\joule',
                quantityKind: DSIQuantityKindPid.QUDTEnergy,
                unitPid:      DSIUnitPid.SIDFJoule,
                uncertainty:  new DSIExpandedMU({
                    valueExpandedMU:     '36000',
                    coverageFactor:      '2',
                    coverageProbability: '0.95',
                    distribution:        'normal',
                }),
            }),
            new DSIReal({
                value:        '20.000',
                unit:         '\\kilo\\watt\\hour',
                quantityKind: DSIQuantityKindPid.QUDTEnergy,
                unitPid:      DSIUnitPid.QUDTKilowattHour,
                uncertainty:  new DSIExpandedMU({
                    valueExpandedMU:     '0.010',
                    coverageFactor:      '2',
                    coverageProbability: '0.95',
                    distribution:        'normal',
                }),
            }),
        ]);

        const qtyCurrent = new DCCQuantity({
            id:      'qty_current_ref',
            name:    'Reference DC Current',
            refType: ['basic_referenceValue', 'eichrecht_dcCurrent'],
            index:   0,
            value:   new DSIReal({
                value:       '250.00',
                unit:        '\\ampere',
                uncertainty: new DSIExpandedMU({
                    valueExpandedMU:     '0.05',
                    coverageFactor:      '2',
                    coverageProbability: '0.95',
                }),
            }),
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
                new DCCUncertainty({
                    name:    'Cable Compensation Uncertainty Formula',
                    content: new DCCFormulaUncertainty({
                        formula:             DCCFormula.fromLatex('u_r(I) = 2 \\cdot 10^{-4}'),
                        coverageFactor:      '2',
                        coverageProbability: '0.95',
                    }),
                }),
            ],
        });

        const qtyEnergy = new DCCQuantity({
            id:      'qty_energy_measured',
            name:    { de: 'Gemessene Energie', en: 'Measured Energy' },
            refType: ['basic_measuredValue', 'eichrecht_transferredEnergy'],
            index:   1,
            value:   energyHybrid,
        });

        const qtyErrorSweep = new DCCQuantity({
            id:      'qty_error_sweep',
            name:    'Relative Error Across Load Points',
            refType: 'basic_measurementError',
            value:   new DSIRealListXmlList({
                values: ['-0.12', '-0.08', '-0.05', '0.03'],
                units:  ['\\percent'],
            }),
            uncertainties: [
                new DCCUncertainty({
                    content: new DCCRelativeUncertainty({
                        mode:                  'xmlList',
                        values:                ['0.05', '0.04', '0.04', '0.05'],
                        units:                 ['\\percent', '\\percent', '\\percent', '\\percent'],
                        coverageFactors:       ['2', '2', '2', '2'],
                        coverageProbabilities: ['0.95', '0.95', '0.95', '0.95'],
                        distributions:         ['normal', 'normal', 'normal', 'normal'],
                    }),
                }),
            ],
        });

        const qtyDsiList = new DCCQuantity({
            name:  'Structured Repeatability Samples',
            value: new DSIList({
                label:    'Voltage Repeatability',
                children: [
                    new DSIRealList({
                        items: [
                            new DSIReal({ value: '800.01', unit: '\\volt' }),
                            new DSIReal({ value: '800.02', unit: '\\volt' }),
                        ],
                    }),
                ],
            }),
        });

        const qtyNoQuantity = new DCCQuantity({
            name:  'Visual Seal Check',
            value: { kind: 'noQuantity', content: DCCRichContent.of('Lead seal intact') },
        });

        const qtyCharsList = new DCCQuantity({
            name:  'Tested Load Profile Codes',
            value: { kind: 'charsXMLList', values: ['LP1_50kW', 'LP2_150kW', 'LP3_400kW'] },
        });

        const qtyDeprecatedRelUnc = new DCCQuantity({
            name:                'Legacy Relative Uncertainty Compatibility Quantity',
            value:               new DSIReal({ value: '500.0', unit: '\\volt' }),
            relativeUncertainty: {
                kind: 'single',
                real: new DSIReal({ value: '0.0001', unit: '\\one' }),
            },
        });

        const tensorList = new DCCList({
            id:            'list_load_matrix',
            name:          '2D Load Point Matrix',
            dateTime:      '2026-12-16T10:30:00Z',
            listDimension: 2,
            items:         [
                qtyCurrent,
                qtyEnergy,
                qtyErrorSweep,
                new DCCRefList({
                    name: 'Referenced Quantities',
                    refs: ['qty_current_ref', 'qty_energy_measured'],
                }),
            ],
        });

        const customForeignXml = new DCCXml({
            id:      'xml_dsi_aux',
            element: new DSIReal({ value: '1.0000', unit: '\\one', label: 'CalibrationFactor' }).toXml(),
        });

        const measurementResults = new DCCMeasurementResultList({
            measurands: [energyMeasurand],
            usedMethods: [
                new DCCUsedMethod({
                    name:                 'DC Reference Comparison Method',
                    norms:                ['PTB-A 50.7', 'IEC 62053-41'],
                    usedMethodQuantities: [
                        new DCCPrimitiveQuantity({
                            name:  'Integration Window',
                            value: new DSIReal({ value: '180', unit: '\\second' }),
                        }),
                    ],
                }),
            ],
            usedSoftware: [
                new DCCSoftware({
                    name:    'CalBench Evaluator',
                    release: '2026.4',
                    type:    'application',
                }),
            ],
            measuringEquipments: new DCCMeasuringEquipmentList({
                name:  'Primary DC Standards',
                items: [
                    new DCCMeasuringEquipment({
                        name:        'Precision DC Power Analyzer',
                        model:       'LMG671-PTB',
                        certificate: prevReport,
                        identifications: [
                            new DCCIdentification({ issuer: 'calibrationLaboratory', value: 'EQ-LMG-009' }),
                        ],
                        measuringEquipmentQuantities: [
                            new DCCInstrumentQuantity({
                                name:  'Shunt Nominal Current',
                                value: new DSIReal({ value: '500', unit: '\\ampere' }),
                            }),
                        ],
                        installedSoftware: [
                            new DCCSoftware({ name: 'Analyzer DSP', release: '7.1.0', type: 'firmware' }),
                        ],
                    }),
                ],
            }),
            influenceConditions: [
                new DCCInfluenceCondition({
                    name:   'Ambient Temperature',
                    status: 'beforeAdjustment',
                    data:   new DCCData([
                        new DCCQuantity({
                            name:  'Room Temperature',
                            value: new DSIRealInterval({ lowerBound: '22.5', upperBound: '23.4', unit: '\\degreecelsius' }),
                        }),
                    ]),
                }),
            ],
            measurementMetaData: [
                new DCCStatementMetaData({
                    name:       'Tariff Register Mode',
                    convention: 'OCMF 1.3',
                    valid:      true,
                }),
            ],
            measurementResults: [
                new DCCMeasurementResult({
                    id:      'mr_dc_fast_charge',
                    name:    { de: 'DC-Energiemessung', en: 'DC Energy Calibration' },
                    results: [
                        new DCCResult({
                            name: 'Load Matrix & Compensation Model',
                            data: new DCCData({
                                items: [
                                    DCCRichContent.of('Evaluated across 4 load points with active cable compensation.'),
                                    linearFormula,
                                    customForeignXml,
                                    tensorList,
                                    qtyDsiList,
                                    qtyNoQuantity,
                                    qtyCharsList,
                                    qtyDeprecatedRelUnc,
                                ],
                            }),
                        }),
                    ],
                }),
            ],
        });

        const dsNs = DCCSchema.XMLDSIG_NAMESPACE_URI;
        const xmlSignature = parseXml(`<ds:Signature xmlns:ds="${dsNs}" Id="sig_main">
  <ds:SignedInfo>
    <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
    <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/>
    <ds:Reference URI="">
      <ds:Transforms>
        <ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>
      </ds:Transforms>
      <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
      <ds:DigestValue>47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=</ds:DigestValue>
    </ds:Reference>
  </ds:SignedInfo>
  <ds:SignatureValue>YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo=</ds:SignatureValue>
</ds:Signature>`).root;

        const commentCustomEl = createXmlElement(qname('https://vanaheimr.org/ns/metrology', 'auditNote', 'vm'), {
            namespaceDeclarations: [{ prefix: 'vm', namespaceUri: 'https://vanaheimr.org/ns/metrology' }],
            children:              [textElement('https://vanaheimr.org/ns/metrology', 'stationId', 'vm', 'DE*GD*E0042')],
        });

        const cert = new DigitalCalibrationCertificate({
            reportTitle:        { de: 'Kalibrierschein', en: 'Calibration Certificate' },
            administrativeData: admin,
            measurementResults,
            comment:            [commentCustomEl],
            document:           embeddedDoc,
            signatures:         [xmlSignature],
        });

        const validation = cert.validate();
        expect(validation.errors).toEqual([]);
        expect(validation.isValid).toBe(true);

        expect(cert.allQuantities()).toHaveLength(7);
        expect(cert.findQuantitiesByRefType('eichrecht_transferredEnergy')).toHaveLength(1);
        expect(cert.findQuantitiesByRefType('eichrecht_transferredEnergy')[0]?.dsiQuantity?.kind).toBe('hybrid');

        const xmlOut   = cert.toXmlString();
        const reparsed = DigitalCalibrationCertificate.parse(xmlOut);
        expect(reparsed.reportTitle?.text('de')).toBe('Kalibrierschein');
        expect(reparsed.reportTitle?.text('en')).toBe('Calibration Certificate');
        expect(reparsed.document?.fileName).toBe('certificate.pdf');
        expect(reparsed.signatures).toHaveLength(1);
        expect(reparsed.comment).toHaveLength(1);
        expect(reparsed.validate().isValid).toBe(true);
        expect(reparsed.toXmlString()).toBe(xmlOut);
    });

    it('enforces domain invariants and supports allowFinalReleaseVersion for schemaVersion="3.4.0"', () => {
        const minimalText = readFileSync(MINIMAL_DCC_PATH, 'utf8').replaceAll('3.4.0-rc.4', '3.4.0');
        const finalCert   = DigitalCalibrationCertificate.parse(minimalText);

        expect(finalCert.schemaVersion).toBe('3.4.0');
        expect(finalCert.validate().isValid).toBe(false);
        expect(finalCert.validate({ allowFinalReleaseVersion: true }).isValid).toBe(true);

        expect(() => new DCCLocation({})).toThrow(DCCModelError);
        expect(() => new DCCText([])).toThrow(DCCModelError);
        expect(DigitalCalibrationCertificate.tryParse('<notADcc/>')).toBeUndefined();
    });

});
