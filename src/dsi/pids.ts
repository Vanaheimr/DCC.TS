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

import { DCCSchema } from '../schemas/dccSchema.js';
import { childElement, elementText, textElement, type XmlElement } from '../xml/ast.js';

/**
 * Ontology framework referenced by a PTB D-SI v2.3.0 persistent identifier (PID).
 */
export type DSIPidFramework = 'SIDF' | 'QUDT';

/**
 * Represents a D-SI v2.3.0 unit persistent identifier (`si:unitPidSIDF` or `si:unitPidQUDT`,
 * as well as `listUnitPid*`, `unitPhPid*`, and `*XMLList` variants).
 */
export class DSIUnitPid {

    readonly framework: DSIPidFramework;
    readonly pid:       string;

    constructor(framework: DSIPidFramework, pid: string) {
        this.framework = framework;
        this.pid       = pid.trim();
        Object.freeze(this);
    }

    /** BIPM SIDF PID for the volt (`V`). */
    static readonly SIDFVolt = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/volt');

    /** BIPM SIDF PID for the ampere (`A`). */
    static readonly SIDFAmpere = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/ampere');

    /** BIPM SIDF PID for the watt (`W`). */
    static readonly SIDFWatt = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/watt');

    /** BIPM SIDF PID for the joule (`J`). */
    static readonly SIDFJoule = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/joule');

    /** BIPM SIDF PID for the ohm (`Ω`). */
    static readonly SIDFOhm = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/ohm');

    /** BIPM SIDF PID for the hertz (`Hz`). */
    static readonly SIDFHertz = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/hertz');

    /** BIPM SIDF PID for the kelvin (`K`). */
    static readonly SIDFKelvin = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/kelvin');

    /** BIPM SIDF PID for the degree Celsius (`°C`). */
    static readonly SIDFDegreeCelsius = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/degreeCelsius');

    /** BIPM SIDF PID for the kilogram (`kg`). */
    static readonly SIDFKilogram = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/kilogram');

    /** BIPM SIDF PID for the metre (`m`). */
    static readonly SIDFMetre = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/metre');

    /** BIPM SIDF PID for the second (`s`). */
    static readonly SIDFSecond = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/second');

    /** BIPM SIDF PID for the coulomb (`C`). */
    static readonly SIDFCoulomb = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/coulomb');

    /** BIPM SIDF PID for the cubic metre (`m³`). */
    static readonly SIDFCubicMetre = new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/cubicMetre');

    /** QUDT v3 PID for the kilowatt-hour (`kWh`). */
    static readonly QUDTKilowattHour = new DSIUnitPid('QUDT', 'http://qudt.org/vocab/unit/KiloW-HR');

    /** QUDT v3 PID for the watt-hour (`Wh`). */
    static readonly QUDTWattHour = new DSIUnitPid('QUDT', 'http://qudt.org/vocab/unit/W-HR');

    /** QUDT v3 PID for the ampere-hour (`Ah`). */
    static readonly QUDTAmpereHour = new DSIUnitPid('QUDT', 'http://qudt.org/vocab/unit/A-HR');

    equals(other: DSIUnitPid | undefined): boolean {
        return this.framework === other?.framework && this.pid === other.pid;
    }

    toXml(baseName = 'unitPid'): XmlElement {
        return textElement(DCCSchema.SI_NAMESPACE_URI, `${baseName}${this.framework}`, 'si', this.pid);
    }

    static tryReadFrom(parent: XmlElement, baseName = 'unitPid'): DSIUnitPid | undefined {
        const si   = DCCSchema.SI_NAMESPACE_URI;
        const sidf = childElement(parent, si, `${baseName}SIDF`);
        if (sidf !== undefined) {
            const val = elementText(sidf).trim();
            if (val.length > 0) {
                return new DSIUnitPid('SIDF', val);
            }
        }
        const qudt = childElement(parent, si, `${baseName}QUDT`);
        if (qudt !== undefined) {
            const val = elementText(qudt).trim();
            if (val.length > 0) {
                return new DSIUnitPid('QUDT', val);
            }
        }
        return undefined;
    }

}

/**
 * Represents a D-SI v2.3.0 quantity-kind persistent identifier (`si:quantityTypeSIDF` or `si:quantityTypeQUDT`,
 * as well as `listQuantityType*` and `*XMLList` variants).
 */
export class DSIQuantityKindPid {

    readonly framework: DSIPidFramework;
    readonly pid:       string;

    constructor(framework: DSIPidFramework, pid: string) {
        this.framework = framework;
        this.pid       = pid.trim();
        Object.freeze(this);
    }

    /** QUDT quantity kind for active electric power (`W`). */
    static readonly QUDTActivePower = new DSIQuantityKindPid('QUDT', 'http://qudt.org/vocab/quantitykind/ActivePower');

    /** QUDT quantity kind for apparent electric power (`VA`). */
    static readonly QUDTApparentPower = new DSIQuantityKindPid('QUDT', 'http://qudt.org/vocab/quantitykind/ApparentPower');

    /** QUDT quantity kind for reactive electric power (`var`). */
    static readonly QUDTReactivePower = new DSIQuantityKindPid('QUDT', 'http://qudt.org/vocab/quantitykind/ReactivePower');

    /** QUDT quantity kind for electric potential difference / voltage (`V`). */
    static readonly QUDTVoltage = new DSIQuantityKindPid('QUDT', 'http://qudt.org/vocab/quantitykind/Voltage');

    /** QUDT quantity kind for electric current (`A`). */
    static readonly QUDTElectricCurrent = new DSIQuantityKindPid('QUDT', 'http://qudt.org/vocab/quantitykind/ElectricCurrent');

    /** QUDT quantity kind for energy (`J` / `Wh`). */
    static readonly QUDTEnergy = new DSIQuantityKindPid('QUDT', 'http://qudt.org/vocab/quantitykind/Energy');

    /** QUDT quantity kind for electric charge (`C` / `Ah`). */
    static readonly QUDTElectricCharge = new DSIQuantityKindPid('QUDT', 'http://qudt.org/vocab/quantitykind/ElectricCharge');

    /** QUDT quantity kind for mass (`kg` / `t`). */
    static readonly QUDTMass = new DSIQuantityKindPid('QUDT', 'http://qudt.org/vocab/quantitykind/Mass');

    /** QUDT quantity kind for time (`s` / `min` / `h` / `d`). */
    static readonly QUDTTime = new DSIQuantityKindPid('QUDT', 'http://qudt.org/vocab/quantitykind/Time');

    /** Whether this PID identifies apparent electric power (`VA`). */
    get isApparentPower(): boolean {
        const lower = this.pid.toLowerCase();
        return lower.endsWith('/apparentpower') || lower.endsWith('#apparentpower');
    }

    /** Whether this PID identifies reactive electric power (`var`). */
    get isReactivePower(): boolean {
        const lower = this.pid.toLowerCase();
        return lower.endsWith('/reactivepower') || lower.endsWith('#reactivepower');
    }

    /** Whether this PID identifies active electric power (`W`). */
    get isActivePower(): boolean {
        const lower = this.pid.toLowerCase();
        return lower.endsWith('/activepower') || lower.endsWith('#activepower') || lower.endsWith('/power');
    }

    equals(other: DSIQuantityKindPid | undefined): boolean {
        return this.framework === other?.framework && this.pid === other.pid;
    }

    toXml(baseName = 'quantityType'): XmlElement {
        return textElement(DCCSchema.SI_NAMESPACE_URI, `${baseName}${this.framework}`, 'si', this.pid);
    }

    static tryReadFrom(parent: XmlElement, baseName = 'quantityType'): DSIQuantityKindPid | undefined {
        const si   = DCCSchema.SI_NAMESPACE_URI;
        const sidf = childElement(parent, si, `${baseName}SIDF`);
        if (sidf !== undefined) {
            const val = elementText(sidf).trim();
            if (val.length > 0) {
                return new DSIQuantityKindPid('SIDF', val);
            }
        }
        const qudt = childElement(parent, si, `${baseName}QUDT`);
        if (qudt !== undefined) {
            const val = elementText(qudt).trim();
            if (val.length > 0) {
                return new DSIQuantityKindPid('QUDT', val);
            }
        }
        return undefined;
    }

}
