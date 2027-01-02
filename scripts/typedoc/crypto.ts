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

// Keep this entry point in a directory without subdirectories. TypeDoc
// 0.28.20 calls the removed Minimatch.matchOne when descending into them.
// Revisit the override and this re-export after TypeStrong/typedoc#3150.

/**
 * Optional `@vanaheimr/dcc/crypto` entry point providing classical,
 * post-quantum (ML-DSA, SLH-DSA), and RFC 10073 composite key generation,
 * import/export (SPKI, PKCS#8, encrypted PKCS#8 PEM), and XMLDSig providers
 * across WebCrypto and Noble.
 *
 * @module @vanaheimr/dcc/crypto
 */

export * from '../../src/crypto.js';
