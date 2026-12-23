import re
import subprocess
import sys
import tokenize
from pathlib import Path

EXCLUDED = {
    ".agents",
    ".worktrees",
    "assets",
    "coverage",
    "dist",
    "docs",
    "generated",
    "node_modules",
    "vendor",
}
LICENSE = re.compile(
    r"#\s*(?:SPDX-(?:FileCopyrightText|License-Identifier):\s*\S|Copyright\s+(?:\(c\)\s*)?\d{4})",
    re.IGNORECASE,
)


def comments(path):
    with path.open("rb") as source:
        for token in tokenize.tokenize(source.readline):
            if token.type != tokenize.COMMENT or LICENSE.match(token.string):
                continue
            line, column = token.start
            if token.start == (1, 0) and token.string.startswith("#!"):
                continue
            if line <= 2 and re.match(r"^[ \t]*#.*?coding[:=][ \t]*[-\w.]+", token.line):
                continue
            yield line, column + 1


def main():
    files = subprocess.check_output(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "*.py"]
    )
    failed = False
    for name in files.decode().split("\0"):
        path = Path(name)
        if EXCLUDED.intersection(path.parts) or not path.is_file():
            continue
        for line, column in comments(path):
            print(f"{path}:{line}:{column}: Source comments are not allowed.", file=sys.stderr)
            failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
