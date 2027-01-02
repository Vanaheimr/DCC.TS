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

export {
    DECIMAL_MINUS_ONE,
    DECIMAL_ONE,
    DECIMAL_ZERO,
    absDecimal,
    formatDSICorrelation,
    formatDSIDecimal,
    formatDSIDof,
    formatDSIProbability,
    formatPositionalDecimal,
    isDSINegativeZero,
    isValidXsdDateTime,
    joinXmlList,
    multiplyDecimal,
    multiplyPreservingScale,
    parseDSIDecimal,
    scaleDecimalByPowerOfTen,
    splitXmlList,
    subtractDecimal,
    toDecimalNumber,
    tryParseDSICorrelation,
    tryParseDSIDecimal,
    tryParseDSIDecimalList,
    tryParseDSIDof,
    tryParseDSIProbability,
    type DSICorrelationValue,
    type DSIDegreesOfFreedom,
    type DSIProbability,
    type DecimalInput,
} from './number.js';

export {
    DSIQuantityKindPid,
    DSIUnitPid,
    type DSIPidFramework,
} from './pids.js';

export {
    DSIUnit,
    canFoldDSIPrefix,
    toDSIUnit,
    type DSIUnitInput,
    type DSIUnitTerm,
} from './unit.js';

export {
    DSICorrelations,
    DSICovarianceMatrix,
    DSICoverageIntervalMU,
    DSIDependenciesMU,
    DSIExpandedMU,
    DSIMultiDependenciesMU,
    DSIRegionMU,
    DSIStandardMU,
    assertDSIUniqueId,
    covarianceComponent,
    parseDSIDistribution,
    tryParseBivariateUncertaintyContainer,
    tryParseMultivariateUncertaintyContainer,
    tryParseUnivariateUncertaintyContainer,
    univariateUncertaintyFromMetrological,
    type DSIBivariateUncertainty,
    type DSICovarianceComponent,
    type DSICoverageIntervalMUOptions,
    type DSIDependenciesMUOptions,
    type DSIExpandedMUOptions,
    type DSIMultivariateUncertainty,
    type DSIRegionKind,
    type DSIRegionMUOptions,
    type DSIStandardMUOptions,
    type DSIUnivariateUncertainty,
} from './uncertainty.js';

export {
    DSIReal,
    type DSIRealMetadata,
    type DSIRealOptions,
} from './real.js';

export {
    DSIRealInterval,
    type DSIRealIntervalOptions,
} from './realInterval.js';

export {
    DSIConstant,
    type DSIConstantOptions,
} from './constant.js';

export {
    DSIComplex,
    type DSIComplexCartesianOptions,
    type DSIComplexForm,
    type DSIComplexPolarOptions,
} from './complex.js';

export {
    DSIHybrid,
    getCoherentSIFamilyAndMagnitude,
    type IDSIQuantityNode,
} from './hybrid.js';

export {
    DSIComplexList,
    DSIComplexListXmlList,
    DSIList,
    DSIRealIntervalXmlList,
    DSIRealList,
    DSIRealListXmlList,
    type DSIComplexListOptions,
    type DSIComplexListXmlListCartesianOptions,
    type DSIComplexListXmlListPolarOptions,
    type DSIListMember,
    type DSIListOptions,
    type DSIRealIntervalXmlListOptions,
    type DSIRealListOptions,
    type DSIRealListXmlListOptions,
} from './lists.js';

export {
    DSIQuantity,
    type AnyDSIQuantity,
} from './quantity.js';
