"""Lille JSON Schema-validator til de nøgleord, kontrakterne i docs/experience/contracts bruger.

Pipelinen validerer, før den skriver (04-data, princip 2). Den fulde validering med ajv sker i
``tests/contracts/geo.test.js``; denne validator skal blot fange fejl, før filerne overhovedet skrives.
Ukendte nøgleord giver en fejl, så validatoren aldrig stille springer en regel over.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from .jsonio import read_json

_ANNOTATIONS = {"$schema", "$id", "title", "description", "$comment", "examples", "default"}
_SUPPORTED = _ANNOTATIONS | {
    "type", "required", "properties", "additionalProperties", "items", "minItems", "maxItems",
    "const", "enum", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "pattern",
}


class SchemaError(ValueError):
    """Data overholder ikke kontrakten."""


def _is_type(value: Any, name: str) -> bool:
    if name == "object":
        return isinstance(value, dict)
    if name == "array":
        return isinstance(value, list)
    if name == "string":
        return isinstance(value, str)
    if name == "boolean":
        return isinstance(value, bool)
    if name == "null":
        return value is None
    if name == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if name == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    raise SchemaError(f"Ukendt type i skema: {name}")


def _errors(value: Any, schema: dict[str, Any], path: str, out: list[str]) -> None:
    unknown = set(schema) - _SUPPORTED
    if unknown:
        raise SchemaError(f"{path}: validatoren kender ikke nøgleordene {sorted(unknown)}")

    if "type" in schema:
        types = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        if not any(_is_type(value, t) for t in types):
            out.append(f"{path}: forventede {schema['type']}, fik {type(value).__name__}")
            return
    if "const" in schema and value != schema["const"]:
        out.append(f"{path}: skal være {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        out.append(f"{path}: {value!r} er ikke en af {schema['enum']}")

    if _is_type(value, "number"):
        if "minimum" in schema and value < schema["minimum"]:
            out.append(f"{path}: {value} < {schema['minimum']}")
        if "maximum" in schema and value > schema["maximum"]:
            out.append(f"{path}: {value} > {schema['maximum']}")
        if "exclusiveMinimum" in schema and value <= schema["exclusiveMinimum"]:
            out.append(f"{path}: {value} <= {schema['exclusiveMinimum']}")
        if "exclusiveMaximum" in schema and value >= schema["exclusiveMaximum"]:
            out.append(f"{path}: {value} >= {schema['exclusiveMaximum']}")
    if isinstance(value, str) and "pattern" in schema and not re.search(schema["pattern"], value):
        out.append(f"{path}: {value!r} matcher ikke {schema['pattern']}")

    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                out.append(f"{path}: mangler {key!r}")
        props: dict[str, Any] = schema.get("properties", {})
        for key, sub in value.items():
            if key in props:
                _errors(sub, props[key], f"{path}.{key}", out)
            elif schema.get("additionalProperties") is False:
                out.append(f"{path}: ukendt felt {key!r}")

    if isinstance(value, list):
        if "minItems" in schema and len(value) < schema["minItems"]:
            out.append(f"{path}: færre end {schema['minItems']} elementer")
        if "maxItems" in schema and len(value) > schema["maxItems"]:
            out.append(f"{path}: flere end {schema['maxItems']} elementer")
        if isinstance(schema.get("items"), dict):
            for index, item in enumerate(value):
                _errors(item, schema["items"], f"{path}[{index}]", out)


def errors(value: Any, schema: dict[str, Any]) -> list[str]:
    out: list[str] = []
    _errors(value, schema, "$", out)
    return out


def validate(value: Any, schema: dict[str, Any], label: str) -> None:
    found = errors(value, schema)
    if found:
        shown = "\n  ".join(found[:20])
        more = f"\n  … og {len(found) - 20} til" if len(found) > 20 else ""
        raise SchemaError(f"{label} overholder ikke kontrakten:\n  {shown}{more}")


def load_contract(contracts_dir: Path, name: str) -> dict[str, Any]:
    return read_json(contracts_dir / name)
