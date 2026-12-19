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

import {
    decodeMetrologicalValue,
    encodeMetrologicalValue,
    formatMetrologicalValue,
    jsonToMcbor,
    mcborToJson,
    parseMetrologicalValue,
    type DecodeValueOptions,
    type EncodeValueOptions,
    type FormatOptions,
    type JsonPath,
    type JsonValue,
    type ParseOptions,
    type ToJsonOptions,
    type UnitRegistry,
} from '@vanaheimr/metrological-cbor';
import type { DigitalCalibrationCertificate } from '../dcc/certificate.js';
import { DSIReal, type DSIRealMetadata } from '../dsi/real.js';
import { tryToMetrologicalValues } from './bridge.js';

// ---------------------------------------------------------------------------
// Single-Quantity CBOR Tag 44252 & Canonical mCBOR Text Bridges
// ---------------------------------------------------------------------------

/**
 * Encodes a PTB D-SI v2.3.0 {@link DSIReal} directly into CBOR Tag 44252 bytes (`Uint8Array`).
 */
export function encodeDSIRealToMcbor(
    real: DSIReal,
    options?: EncodeValueOptions & { readonly allowStandardUncertaintyFallback?: boolean | undefined },
): Uint8Array {
    const mv = real.toMetrologicalValue({
        allowStandardUncertaintyFallback: options?.allowStandardUncertaintyFallback ?? true,
    });
    return encodeMetrologicalValue(mv, options);
}

/**
 * Decodes CBOR Tag 44252 bytes (`Uint8Array`) directly into a PTB D-SI v2.3.0 {@link DSIReal}.
 */
export function decodeDSIRealFromMcbor(
    bytes: Uint8Array,
    metadata?: DSIRealMetadata,
    decodeOptions?: DecodeValueOptions,
): DSIReal {
    const mv = decodeMetrologicalValue(bytes, decodeOptions);
    return DSIReal.fromMetrologicalValue(mv, metadata);
}

/**
 * Formats a {@link DSIReal} into canonical mCBOR measurement text (e.g. `"(230.00 +/- 0.12) V, k=2"`).
 */
export function formatDSIRealAsMcborText(
    real: DSIReal,
    options?: FormatOptions & { readonly allowStandardUncertaintyFallback?: boolean | undefined },
): string {
    const mv = real.toMetrologicalValue({
        allowStandardUncertaintyFallback: options?.allowStandardUncertaintyFallback ?? true,
    });
    return formatMetrologicalValue(mv, options);
}

/**
 * Parses a canonical mCBOR measurement text string directly into a PTB D-SI v2.3.0 {@link DSIReal}.
 */
export function parseDSIRealFromMcborText(
    text: string,
    metadata?: DSIRealMetadata,
    parseOptions?: ParseOptions,
): DSIReal {
    const mv = parseMetrologicalValue(text, parseOptions);
    return DSIReal.fromMetrologicalValue(mv, metadata);
}

// ---------------------------------------------------------------------------
// Whole-Certificate JSON & CBOR Tag 44252 Projection
// ---------------------------------------------------------------------------

export interface DCCProjectedQuantity {
    readonly id?:      string | undefined;
    readonly name?:    string | undefined;
    readonly refType?: readonly string[] | undefined;
    readonly dsiKind:  string;
    /** Canonical mCBOR reading text for scalar or hybrid quantities. */
    readonly reading?:  string | undefined;
    /** Canonical mCBOR reading text array for list quantities (`si:realListXMLList` / `si:hybrid` entries). */
    readonly readings?: readonly string[] | undefined;
}

export interface DCCMetrologyProjection {
    readonly schemaVersion:        string;
    readonly uniqueIdentifier:     string;
    readonly beginPerformanceDate: string;
    readonly endPerformanceDate:   string;
    readonly quantities:           readonly DCCProjectedQuantity[];
}

/**
 * Schema-aware reading detection predicate for {@link DCCMetrologyProjection}:
 * converts `quantities[*].reading` and `quantities[*].readings[*]` into CBOR Tag 44252
 * while never misinterpreting prose fields (`name`, `uniqueIdentifier`, `id`, dates) as readings.
 */
export function isProjectedReadingPath(_text: string, path: JsonPath): boolean {
    const last = path[path.length - 1];
    const prev = path[path.length - 2];
    return last === 'reading' || (prev === 'readings' && typeof last === 'number');
}

/**
 * Projects all D-SI measurement quantities of a {@link DigitalCalibrationCertificate} into a compact,
 * schema-typed JSON document whose readings use canonical `@vanaheimr/metrological-cbor` text notation.
 */
export function projectCertificateToJson(
    certificate: DigitalCalibrationCertificate,
    options?: {
        readonly lang?:                             string | undefined;
        readonly allowStandardUncertaintyFallback?: boolean | undefined;
        readonly registry?:                         UnitRegistry | undefined;
    },
): DCCMetrologyProjection {
    const allowFallback = options?.allowStandardUncertaintyFallback ?? true;
    const projected: DCCProjectedQuantity[] = [];

    for (const qty of certificate.allQuantities()) {
        const dsi     = qty.dsiQuantity;
        const dsiKind = dsi?.kind ?? qty.value.kind;
        let reading: string | undefined;
        let readings: readonly string[] | undefined;

        if (dsi !== undefined) {
            if (dsi.kind === 'real' || dsi.kind === 'constant') {
                const mv = dsi.tryToMetrologicalValue({
                    allowStandardUncertaintyFallback: allowFallback,
                    registry:                         options?.registry,
                });
                if (mv !== undefined) {
                    reading = formatMetrologicalValue(mv);
                }
            } else if (dsi.kind === 'hybrid') {
                const mv = dsi.tryGetMetrologicalValue();
                if (mv !== undefined) {
                    reading = formatMetrologicalValue(mv);
                }
                const allHybridReadings: string[] = [];
                for (const item of dsi.representations) {
                    if (item.kind === 'real' || item.kind === 'constant') {
                        const realOrConst = item as DSIReal;
                        const itemMv      = realOrConst.tryToMetrologicalValue({
                            allowStandardUncertaintyFallback: allowFallback,
                            registry:                         options?.registry,
                        });
                        if (itemMv !== undefined) {
                            allHybridReadings.push(formatMetrologicalValue(itemMv));
                        }
                    }
                }
                if (allHybridReadings.length > 0) {
                    readings = Object.freeze(allHybridReadings);
                }
            } else if (dsi.kind === 'realListXMLList') {
                const mvs = tryToMetrologicalValues(dsi, {
                    allowStandardUncertaintyFallback: allowFallback,
                    registry:                         options?.registry,
                });
                if (mvs !== undefined) {
                    readings = Object.freeze(mvs.map(v => formatMetrologicalValue(v)));
                }
            }
        }

        const name = qty.name?.text(options?.lang);
        projected.push(Object.freeze({
            ...(qty.id !== undefined      ? { id: qty.id }           : {}),
            ...(name !== undefined        ? { name }                 : {}),
            ...(qty.refType !== undefined ? { refType: qty.refType } : {}),
            dsiKind,
            ...(reading !== undefined     ? { reading }              : {}),
            ...(readings !== undefined    ? { readings }             : {}),
        }));
    }

    return Object.freeze({
        schemaVersion:        certificate.schemaVersion,
        uniqueIdentifier:     certificate.administrativeData.coreData.uniqueIdentifier,
        beginPerformanceDate: certificate.administrativeData.coreData.beginPerformanceDate,
        endPerformanceDate:   certificate.administrativeData.coreData.endPerformanceDate,
        quantities:           Object.freeze(projected),
    });
}

/**
 * Encodes a {@link DigitalCalibrationCertificate} (or precomputed {@link DCCMetrologyProjection})
 * into compact binary mCBOR where every `reading` / `readings[*]` entry is encoded as CBOR Tag 44252.
 */
export function encodeCertificateProjectionToMcbor(
    certificateOrProjection: DigitalCalibrationCertificate | DCCMetrologyProjection,
    options?: {
        readonly lang?:     string | undefined;
        readonly registry?: UnitRegistry | undefined;
    },
): Uint8Array {
    const projection: DCCMetrologyProjection = 'administrativeData' in certificateOrProjection
        ? projectCertificateToJson(certificateOrProjection, {
              lang:     options?.lang,
              registry: options?.registry,
          })
        : certificateOrProjection;

    return jsonToMcbor(projection as unknown as JsonValue, {
        ...(options?.registry !== undefined ? { registry: options.registry } : {}),
        readings: isProjectedReadingPath,
    });
}

/**
 * Decodes an mCBOR binary projection produced by {@link encodeCertificateProjectionToMcbor}
 * back into a {@link DCCMetrologyProjection} with exact canonical reading strings.
 */
export function decodeCertificateProjectionFromMcbor(
    bytes: Uint8Array,
    options?: ToJsonOptions,
): DCCMetrologyProjection {
    return mcborToJson(bytes, options) as unknown as DCCMetrologyProjection;
}
