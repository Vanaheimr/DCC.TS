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

import type { XmlElement } from './ast.js';

/** XML 1.0 `S` production. `String.prototype.trim` and `\s` also match characters such as U+00A0. */
export function isXmlBlank(text: string): boolean {
    return !/[^\t\n\r ]/.test(text);
}

/** Copies bindings into a record without `Object.prototype`, so prefixes such as `constructor` stay unbound. */
export function namespaceRecord(source?: Readonly<Record<string, string>>): Record<string, string> {
    return Object.assign(Object.create(null) as Record<string, string>, source);
}

/**
 * Prefix bindings of the current element during a depth-first walk. Restoring a mark undoes only
 * the bindings added since, so the cost follows the declarations rather than elements times scope size.
 */
export class NamespaceBindings {
    readonly #bindings = new Map<string, string>();
    readonly #undo: (readonly [prefix: string, previous: string | undefined])[] = [];

    constructor(initial: Readonly<Record<string, string>> = {}) {
        for (const [prefix, uri] of Object.entries(initial)) {
            this.#bindings.set(prefix, uri);
        }
    }

    get(prefix: string): string | undefined {
        return this.#bindings.get(prefix);
    }

    /** Binds `prefix`, or removes its binding when `uri` is `undefined`. */
    set(prefix: string, uri: string | undefined): void {
        this.#undo.push([prefix, this.#bindings.get(prefix)]);
        this.#apply(prefix, uri);
    }

    mark(): number {
        return this.#undo.length;
    }

    restore(mark: number): void {
        while (this.#undo.length > mark) {
            const entry = this.#undo.pop();
            if (entry !== undefined) {
                this.#apply(entry[0], entry[1]);
            }
        }
    }

    #apply(prefix: string, uri: string | undefined): void {
        if (uri === undefined) {
            this.#bindings.delete(prefix);
        } else {
            this.#bindings.set(prefix, uri);
        }
    }
}

/** One binding introduced by an element. An empty URI for the empty prefix resets the default namespace. */
export interface NamespaceBinding {
    readonly prefix:       string;
    readonly namespaceUri: string;
}

/** Bindings that one document may copy into records up front. Certificates need a few dozen. */
const EAGER_BINDINGS = 50_000;

/**
 * Scope of a parsed element. Shares its ancestors. Records are built up front while the document stays
 * within {@link EAGER_BINDINGS}, and only on first access beyond that.
 */
export class NamespaceScope {
    readonly #parent: NamespaceScope | undefined;
    readonly #added:  readonly NamespaceBinding[];
    readonly #size:   number;
    readonly #budget: { left: number };
    #record:          Readonly<Record<string, string>> | undefined;

    constructor(added: readonly NamespaceBinding[], parent?: NamespaceScope) {
        this.#added  = added;
        this.#parent = parent;
        this.#size   = added.length + (parent === undefined ? 0 : parent.#size);
        this.#budget = parent === undefined ? { left: EAGER_BINDINGS } : parent.#budget;
        this.#budget.left -= this.#size;
        if (this.#budget.left >= 0) {
            this.#record = this.#build();
        }
    }

    /** The record if it already exists. */
    get builtRecord(): Readonly<Record<string, string>> | undefined {
        return this.#record;
    }

    get record(): Readonly<Record<string, string>> {
        return this.#record ??= this.#build();
    }

    #build(): Readonly<Record<string, string>> {
        const record = namespaceRecord(this.#parent?.record);
        for (const { prefix, namespaceUri } of this.#added) {
            if (prefix === '' && namespaceUri === '') {
                delete record[''];
            } else {
                record[prefix] = namespaceUri;
            }
        }
        return Object.freeze(record);
    }
}

/**
 * Creates a frozen element. A data property keeps one object shape for all elements of ordinary
 * documents. An accessor per element would make every later property access slower.
 */
export function scopedElement(
    element: Omit<XmlElement, 'kind' | 'inScopeNamespaces'>,
    scope: NamespaceScope,
): XmlElement {
    const { name, attributes, namespaceDeclarations, children, location } = element;
    const inScopeNamespaces = scope.builtRecord;
    const result: XmlElement = inScopeNamespaces !== undefined
        ? { kind: 'element', name, attributes, namespaceDeclarations, inScopeNamespaces, children }
        : {
            kind: 'element', name, attributes, namespaceDeclarations,
            get inScopeNamespaces(): Readonly<Record<string, string>> { return scope.record; },
            children,
        };
    return Object.freeze(location === undefined ? result : Object.assign(result, { location }));
}
