"""Validate the normalized rule library under baselines/ against the schemas,
plus the hand-edited display-name vocabulary and platforms file when present."""

import datetime
import functools
import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from tools.file_references import file_reference_errors, repository_script_reader
from tools.odv_placeholders import placeholder_errors

REPOSITORY_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BASELINES_DIR = REPOSITORY_ROOT / "baselines"
VOCABULARY_FILE_NAME = "_vocabulary.json"
PLATFORMS_FILE_NAME = "_platforms.json"


def load_schema(name: str) -> dict:
    schema_path = REPOSITORY_ROOT / "baselines" / f"_{name}.schema.json"
    return json.loads(schema_path.read_text(encoding="utf-8"))


@functools.cache
def _schema_validator(schema_name: str) -> Draft202012Validator:
    # Built once per schema: reading and compiling it for each of the library's tens of thousands of files dominated validation time.
    return Draft202012Validator(load_schema(schema_name))


def schema_errors(instance: dict, schema_name: str = "rule") -> list[str]:
    errors = sorted(_schema_validator(schema_name).iter_errors(instance), key=lambda error: list(error.absolute_path))
    return [f"{error.json_path}: {error.message}" for error in errors]


def _validate_document(path: Path, schema_name: str, errors: list[str]) -> dict | None:
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        errors.append(f"{path}: file not found")
        return None
    except (OSError, ValueError) as problem:
        errors.append(f"{path}: cannot read JSON ({problem})")
        return None

    schema_problems = schema_errors(document, schema_name)
    errors.extend(f"{path}: {problem}" for problem in schema_problems)
    return None if schema_problems else document


def applicability_errors(rule: dict) -> list[str]:
    errors: list[str] = []
    seen_pairs: set[tuple] = set()
    for entry in rule["applicability"]:
        pair = (entry["target"], entry["version"])
        if pair in seen_pairs:
            errors.append(
                f"{rule['id']}: applicability lists target {pair[0]!r} version {pair[1]!r} more than once"
            )
        seen_pairs.add(pair)
    return errors


CURRENT_RELEASE_FIELDS = (
    ("release_tag", "tag"),
    ("commit_sha", "commit_sha"),
    ("retrieved_date", "retrieved_date"),
    ("index_path", "index_path"),
    ("rule_count", "rule_count"),
)


def _validate_release(baselines_dir: Path, release: dict, errors: list[str]) -> None:
    index_path = baselines_dir / release["index_path"]
    index = _validate_document(index_path, "index", errors)
    if index is None:
        return

    if len(index["rules"]) != release["rule_count"]:
        errors.append(
            f"{index_path}: manifest rule_count {release['rule_count']} "
            f"does not match {len(index['rules'])} index entries"
        )

    for entry in index["rules"]:
        rule_path = index_path.parent / entry["file"]
        rule = _validate_document(rule_path, "rule", errors)
        if rule is None:
            continue
        if rule["id"] != entry["id"]:
            errors.append(
                f"{rule_path}: rule id {rule['id']} does not match index id {entry['id']}"
            )
        if rule["source"]["release_tag"] != release["tag"]:
            errors.append(
                f"{rule_path}: source release_tag {rule['source']['release_tag']!r} "
                f"does not match release {release['tag']!r}"
            )
        errors.extend(f"{rule_path}: {problem}" for problem in applicability_errors(rule))
        repository_root = baselines_dir.resolve().parent
        errors.extend(f"{rule_path}: {problem}" for problem in file_reference_errors(rule, repository_root))
        errors.extend(
            f"{rule_path}: {problem}"
            for problem in placeholder_errors(rule, repository_script_reader(repository_root))
        )


def manifest_consistency_errors(manifest: dict) -> list[str]:
    errors: list[str] = []
    for source in manifest["sources"]:
        releases = source["releases"]
        for release in releases:
            for date_field in ("published_date", "retrieved_date"):
                try:
                    datetime.date.fromisoformat(release[date_field])
                except ValueError:
                    errors.append(
                        f"{source['name']}: release {release['tag']} has {date_field} {release[date_field]!r}, which is not a real date"
                    )
        # The same order merged_manifest writes: oldest first, a tie on the day broken by tag.
        if releases != sorted(releases, key=lambda release: (release["published_date"], release["tag"])):
            errors.append(f"{source['name']}: releases are not sorted oldest first by (published_date, tag)")
        for field_name in ("tag", "label"):
            values = [release[field_name] for release in releases]
            for value in sorted({value for value in values if values.count(value) > 1}):
                errors.append(f"{source['name']}: release {field_name} {value!r} is listed more than once")
        newest = releases[-1]
        for source_field, release_field in CURRENT_RELEASE_FIELDS:
            if source[source_field] != newest[release_field]:
                errors.append(
                    f"{source['name']}: {source_field} {source[source_field]!r} does not match "
                    f"the newest release's {release_field} {newest[release_field]!r}"
                )
    return errors


def _unlisted_release_folder_errors(baselines_dir: Path, source: dict) -> list[str]:
    releases_dir = baselines_dir / source["name"] / "releases"
    if not releases_dir.is_dir():
        return []
    listed_tags = {release["tag"] for release in source["releases"]}
    return [
        f"{folder}: release folder has no entry in the manifest"
        for folder in sorted(releases_dir.iterdir())
        if folder.is_dir() and not folder.name.startswith(".") and folder.name not in listed_tags
    ]


def _validate_source(baselines_dir: Path, source: dict, errors: list[str]) -> None:
    for release in source["releases"]:
        _validate_release(baselines_dir, release, errors)
    errors.extend(_unlisted_release_folder_errors(baselines_dir, source))


def duplicate_term_errors(vocabulary_file: dict) -> list[str]:
    errors: list[str] = []
    for vocabulary_name, entries in vocabulary_file["vocabularies"].items():
        label_by_term: dict[str, str] = {}
        for entry in entries:
            for term in entry["terms"]:
                if term in label_by_term:
                    errors.append(
                        f"{vocabulary_name}: term {term!r} is listed under both "
                        f"{label_by_term[term]!r} and {entry['label']!r}"
                    )
                else:
                    label_by_term[term] = entry["label"]
    return errors


def _validate_vocabulary(baselines_dir: Path, errors: list[str]) -> None:
    vocabulary_path = baselines_dir / VOCABULARY_FILE_NAME
    if not vocabulary_path.exists():
        return
    vocabulary_file = _validate_document(vocabulary_path, "vocabulary", errors)
    if vocabulary_file is not None:
        errors.extend(f"{vocabulary_path}: {problem}" for problem in duplicate_term_errors(vocabulary_file))


def platform_consistency_errors(platforms_file: dict) -> list[str]:
    errors: list[str] = []
    seen_ids: set[str] = set()
    platform_id_by_term: dict[str, str] = {}
    for platform in platforms_file["platforms"]:
        platform_id = platform["id"]
        if platform_id in seen_ids:
            errors.append(f"platform id {platform_id!r} is listed more than once")
        seen_ids.add(platform_id)
        for term in platform["terms"]:
            if term in platform_id_by_term and platform_id_by_term[term] != platform_id:
                errors.append(
                    f"term {term!r} is listed under both {platform_id_by_term[term]!r} and {platform_id!r}"
                )
            else:
                platform_id_by_term[term] = platform_id
    return errors


def _validate_platforms(baselines_dir: Path, errors: list[str]) -> None:
    platforms_path = baselines_dir / PLATFORMS_FILE_NAME
    if not platforms_path.exists():
        return
    platforms_file = _validate_document(platforms_path, "platforms", errors)
    if platforms_file is not None:
        errors.extend(f"{platforms_path}: {problem}" for problem in platform_consistency_errors(platforms_file))


def validate_library(baselines_dir: Path) -> list[str]:
    errors: list[str] = []
    _validate_vocabulary(baselines_dir, errors)
    _validate_platforms(baselines_dir, errors)
    manifest = _validate_document(baselines_dir / "_manifest.json", "manifest", errors)
    if manifest is None:
        return errors
    errors.extend(manifest_consistency_errors(manifest))
    for source in manifest["sources"]:
        _validate_source(baselines_dir, source, errors)
    return errors


def main(arguments: list[str]) -> int:
    baselines_dir = Path(arguments[0]) if arguments else DEFAULT_BASELINES_DIR
    errors = validate_library(baselines_dir)
    for error in errors:
        print(error, file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
