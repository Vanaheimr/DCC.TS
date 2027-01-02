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

import { DSIError } from '../errors.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import { childElements, equalsQName, formatClarkName, type XmlElement } from '../xml/ast.js';
import { DSIComplex } from './complex.js';
import { DSIConstant } from './constant.js';
import { DSIHybrid, type IDSIQuantityNode } from './hybrid.js';
import {
    DSIComplexList,
    DSIComplexListXmlList,
    DSIList,
    DSIRealIntervalXmlList,
    DSIRealList,
    DSIRealListXmlList,
} from './lists.js';
import { DSIReal } from './real.js';
import { DSIRealInterval } from './realInterval.js';

/**
 * Discriminated union of all PTB D-SI v2.3.0 quantity and list types (`https://ptb.de/si`).
 */
export type AnyDSIQuantity =
    | DSIReal
    | DSIRealInterval
    | DSIConstant
    | DSIComplex
    | DSIHybrid<AnyDSIQuantity>
    | DSIRealList
    | DSIRealListXmlList
    | DSIRealIntervalXmlList
    | DSIComplexList
    | DSIComplexListXmlList
    | DSIList;

function tryParseHybrid(element: XmlElement): DSIHybrid<AnyDSIQuantity> | undefined {
    if (!equalsQName(element.name, DSIHybrid.XML_NAME)) {
        return undefined;
    }
    const children = childElements(element);
    const first    = children[0];
    if (first === undefined) {
        return undefined;
    }
    const parsed: AnyDSIQuantity[] = [];
    for (const child of children) {
        if (!equalsQName(child.name, first.name) || equalsQName(child.name, DSIHybrid.XML_NAME)) {
            return undefined;
        }
        const item = DSIQuantity.tryParse(child);
        if (item === undefined) {
            return undefined;
        }
        parsed.push(item);
    }
    try {
        return new DSIHybrid(parsed);
    } catch {
        return undefined;
    }
}

/**
 * Polymorphic parser for PTB D-SI v2.3.0 quantity and list XML elements (`https://ptb.de/si`).
 */
export const DSIQuantity = Object.freeze({

    /**
     * Parses a D-SI v2.3.0 {@link XmlElement} into its strongly-typed {@link AnyDSIQuantity} representation,
     * throwing {@link DSIError} if invalid.
     */
    parse(element: XmlElement): AnyDSIQuantity {
        const parsed = DSIQuantity.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError(
                'ERR_DSI_QUANTITY_INVALID',
                `Element '${formatClarkName(element.name)}' could not be parsed as a valid D-SI v2.3.0 quantity.`,
                element.location,
            );
        }
        return parsed;
    },

    /**
     * Attempts to parse a D-SI v2.3.0 {@link XmlElement} into its strongly-typed {@link AnyDSIQuantity} representation.
     */
    tryParse(element: XmlElement): AnyDSIQuantity | undefined {
        if (element.name.namespaceUri !== DCCSchema.SI_NAMESPACE_URI) {
            return undefined;
        }

        switch (element.name.localName) {
            case 'real':
                return DSIReal.tryParse(element);
            case 'realInterval':
                return DSIRealInterval.tryParse(element);
            case 'constant':
                return DSIConstant.tryParse(element);
            case 'complex':
                return DSIComplex.tryParse(element);
            case 'hybrid':
                return tryParseHybrid(element);
            case 'realList':
                return DSIRealList.tryParse(element);
            case 'realListXMLList':
                return DSIRealListXmlList.tryParse(element);
            case 'realIntervalXMLList':
                return DSIRealIntervalXmlList.tryParse(element);
            case 'complexList':
                return DSIComplexList.tryParse(element);
            case 'complexListXMLList':
                return DSIComplexListXmlList.tryParse(element);
            case 'list':
                return DSIList.tryParse(element);
            default:
                return undefined;
        }
    },

});

export type { IDSIQuantityNode };
