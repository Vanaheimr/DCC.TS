# Copyright (c) 2026-2027 GraphDefined GmbH
# SPDX-License-Identifier: Apache-2.0
"""Refresh the offline SVRL corpus using the sibling DCCConformanceTests environment."""
import gzip
import json
import sys
from collections import defaultdict
from copy import deepcopy
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SUITE = ROOT.parent / "DCCConformanceTests"
PROFILE = ROOT / "schemas/v3.4.0/dcc-3.4.0-rc.4.sch"
TARGET = ROOT / "tests/assets/schematron-reference.json.gz"
sys.path[:0] = [str(SUITE), str(SUITE / "libs/dcclib/src")]

from lxml import etree as ET
from dcclib.validation import SchematronValidator
from vectors.schematron import cases

SCH = '{http://purl.oclc.org/dsdl/schematron}'
SVRL = '{http://purl.oclc.org/dsdl/svrl}'


def inputs():
    rows = list(cases())
    for row in rows:
        yield row.key, row.document
    # The XSD-valid suite cannot exercise the missing-version guard.
    missing = deepcopy(rows[0].document)
    del missing.attrib["schemaVersion"]
    yield "missing-version", missing
    # Exercise this repository's arbitrary-exponent REL-RATIO predicate.
    for factor in ("2e0", "2.01e0"):
        doc = deepcopy(next(row.document for row in rows if row.key.startswith("relative-")
                            and row.key.endswith("-percent")))
        doc.find(".//{https://ptb.de/si}real/{https://ptb.de/si}value").text = "-1e2"
        doc.find(".//{https://ptb.de/dcc}relativeUncertaintySingle/{https://ptb.de/si}value").text = factor
        yield "scientific-" + factor, doc


def main():
    processor = SchematronValidator.from_file(str(PROFILE)).xslt_processor
    by_context = defaultdict(set)
    for check in ET.parse(str(PROFILE)).iter(SCH + "assert", SCH + "report"):
        by_context[check.getparent().get("context")].add(check.get("id"))
    vectors = []
    for key, document in inputs():
        xml = ET.tostring(document, encoding="unicode")
        svrl = ET.fromstring(processor.transform_str(xml).encode())
        if svrl.tag != SVRL + "schematron-output":
            raise ValueError(f"{key}: no Schematron report")
        # A silent check only counts as a control if its rule actually fired.
        active = set()
        for rule in svrl.iter(SVRL + "fired-rule"):
            active.update(by_context[rule.get("context")])
        findings = []
        for node in svrl.iter(SVRL + "failed-assert", SVRL + "successful-report"):
            message = " ".join("".join(node.find(SVRL + "text").itertext()).split())
            findings.append(dict(id=node.get("id"), role=node.get("role"),
                                 location=node.get("location"), message=message))
        vectors.append(dict(key=key, xml=xml, active=sorted(active), findings=findings))
    data = dict(profileSha256=sha256(PROFILE.read_bytes()).hexdigest(), vectors=vectors)
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    if sys.argv[1:] == ["--write"]:
        TARGET.write_bytes(gzip.compress(payload, mtime=0))
    elif sys.argv[1:]:
        sys.exit("Usage: schematron-reference.py [--write]")
    elif gzip.decompress(TARGET.read_bytes()) != payload:
        sys.exit("Reference corpus differs. Review the SVRL changes before regenerating.")
    print(f"{len(vectors)} independent SVRL cases for {data['profileSha256']}")


if __name__ == "__main__":
    main()
