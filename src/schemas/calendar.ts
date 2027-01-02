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

// XSD 1.0 date/dateTime share a calendar and timezone. Never let Date normalize invalid input.
const CALENDAR = /^-?(\d{4,})-(\d{2})-(\d{2})(T(?:(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?|24:00:00(?:\.0+)?))?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))?$/;
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function validCalendar(value: string, type: 'date' | 'dateTime'): boolean {
    const match = CALENDAR.exec(value);
    if (!match || (match[4] !== undefined) !== (type === 'dateTime')) return false;
    const year = match[1] ?? '';
    if (year === '0000' || (year.length > 4 && year.startsWith('0'))) return false;

    // 10,000 is a multiple of 400. Only the last four digits affect leap years,
    // even for years far beyond the safe integer range.
    const cycle = Number(year.slice(-4)) % 400;
    const leap = cycle % 4 === 0 && (cycle % 100 !== 0 || cycle === 0);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const last = month === 2 && leap ? 29 : (DAYS[month - 1] ?? 0);
    return day >= 1 && day <= last;
}
