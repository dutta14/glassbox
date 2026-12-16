#!/usr/bin/env python3
"""Keep the Glassbox roadmap in sync everywhere, from one source.

Source of truth: the roadmap package (default ~/GitHub/glassbox-roadmap-specs, override with
GLASSBOX_ROADMAP_PKG). Its brainstorming/*.html is merged by combined-roadmap/build-combined-roadmap.py.

    build     package HTML -> package milestone-specs/*.md   (local only)
    pr        copy package milestone-specs/ into this repo's specs/roadmap/ on a branch, open a PR
    issues    update the 30 GitHub issues (and board) to match specs/roadmap/ on origin/main
    status    show what differs between package, repo, and issues

Order matters: build -> pr -> (checks pass, merge the PR) -> issues. Issue bodies link to files
and images on main, so `issues` refuses to run until the working tree matches origin/main.
Issue numbers live in github-issues.json next to this script, keyed by lane-NN.
"""
import argparse
import datetime
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO_DIR = HERE.parents[2]
SPECS = REPO_DIR / "specs" / "roadmap"
PKG = Path(os.environ.get("GLASSBOX_ROADMAP_PKG", "~/GitHub/glassbox-roadmap-specs")).expanduser()
SRC = PKG / "milestone-specs"
REPO = "dutta14/glassbox"
PROJECT_NUMBER, PROJECT_OWNER = "2", "dutta14"
MAP_FILE = HERE / "github-issues.json"
RAW = f"https://raw.githubusercontent.com/{REPO}/main/specs/roadmap/images/"
BLOB = f"https://github.com/{REPO}/blob/main/specs/roadmap/"
MILESTONES = {"notes": "Notes and writing", "ai": "AI", "editor": "Editor and linking", "creative": "Creative practice"}
GENERATED_LANES = ("notes", "ai")  # built from the package; the other lanes are authored in this repo
AUTHORED_LANES = tuple(k for k in MILESTONES if k not in GENERATED_LANES)
LAST_IN_PHASE = (3, 7, 10)
TRAILER = "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"


def run(*cmd, cwd=None, check=True):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if check and r.returncode:
        sys.exit(f"command failed: {' '.join(cmd)}\n{r.stderr.strip()}")
    return r.stdout.strip()


def phase(n):
    return "crawl" if n <= 3 else "walk" if n <= 7 else "run"


def load_specs():
    specs = {}
    for f in sorted(SPECS.glob("*-[0-9][0-9]-*.md")):
        lane, num = f.stem.split("-")[0], int(f.stem.split("-")[1])
        specs[f"{lane}-{num:02d}"] = f
    if len(specs) != 10 * len(MILESTONES):
        sys.exit(f"expected {10 * len(MILESTONES)} specs in {SPECS}, found {len(specs)}; pull main or run `build` and `pr`")
    return specs


def plain_title(md_title):
    return md_title.replace("\\", "")


def render_issue(key, specs, numbers):
    """Issue title and body for one milestone. Cross-links become issue URLs when known."""
    text = specs[key].read_text()
    md_title = re.match(r"# (.*)\n", text).group(1)
    body = text.split("\n", 1)[1].lstrip("\n").split("\n---\n")[0].rstrip()
    stem_to_key = {f.stem: k for k, f in specs.items()}

    def target(stem):
        k = stem_to_key[stem]
        return f"https://github.com/{REPO}/issues/{numbers[k]}" if k in numbers else f"{BLOB}{stem}.md"

    body = re.sub(r"\]\(images/([^)]+)\)", lambda m: f"]({RAW}{m.group(1)})", body)
    body = re.sub(r"\]\(((?:notes|ai|editor|creative)-\d\d-[a-z0-9-]+)\.md\)", lambda m: f"]({target(m.group(1))})", body)

    lane, n = key.split("-")[0], int(key.split("-")[1])
    nav = []
    for label, step in (("Previous", n - 1), ("Next", n + 1)):
        if 1 <= step <= 10:
            other = f"{lane}-{step:02d}"
            t = re.sub(r"^\[[^\]]*\]\s*", "", plain_title(re.match(r"# (.*)\n", specs[other].read_text()).group(1)))
            nav.append(f"{label}: [{t}]({target(specs[other].stem)})")
    head = (f"> **Proposed, not implemented.** Full spec in the repo: [`specs/roadmap/{specs[key].stem}.md`]"
            f"({BLOB}{specs[key].stem}.md). Reading order is not a dependency; this milestone is independently deliverable.\n\n")
    return plain_title(md_title), head + body + "\n\n---\n\n" + " · ".join(nav) + "\n"


def need_pkg():
    if not SRC.parent.exists():
        sys.exit(f"roadmap package not found at {PKG}; set GLASSBOX_ROADMAP_PKG")


def cmd_build(_):
    need_pkg()
    for script in ("build-combined-roadmap.py", "build-milestone-specs.py"):
        print(run(sys.executable, script, cwd=PKG / "combined-roadmap"))


def main_tree(tmp):
    """Extract origin/main:specs/roadmap into tmp and return its path."""
    run("git", "fetch", "-q", "origin", "main", cwd=REPO_DIR)
    data = subprocess.run(["git", "archive", "origin/main", "specs/roadmap"], cwd=REPO_DIR, capture_output=True, check=True).stdout
    tarfile.open(fileobj=io.BytesIO(data)).extractall(tmp)
    return Path(tmp) / "specs" / "roadmap"


def tree_diff(a, b):
    """Relative paths that are missing from one tree or differ in content."""
    files = lambda d: {p.relative_to(d) for p in d.rglob("*") if p.is_file()}
    fa, fb = files(a), files(b)
    return sorted(str(p) for p in (fa ^ fb) | {p for p in fa & fb if (a / p).read_bytes() != (b / p).read_bytes()})


def compose_readme(dest):
    """Append the authored lanes to the generated index and fix its milestone count and lane list."""
    lanes = [(k, sorted(dest.glob(f"{k}-[0-9][0-9]-*.md"))) for k in AUTHORED_LANES]
    lanes = [(k, files) for k, files in lanes if files]
    if not lanes:
        return
    readme = dest / "README.md"
    text = readme.read_text()
    total = 20 + sum(len(files) for _, files in lanes)
    old = "Twenty proposed milestones, ten per lane (Notes and writing, AI)"
    if old not in text:
        sys.exit("README intro changed upstream; update compose_readme")
    word = {20: "Twenty", 30: "Thirty", 40: "Forty"}.get(total, str(total))
    names = ", ".join(["Notes and writing", "AI"] + [MILESTONES[k] for k, _ in lanes])
    text = text.replace(old, f"{word} proposed milestones, ten per lane ({names})")
    out = []
    for key, files in lanes:
        while out and out[-1] == "":
            out.pop()
        out += ["", f"## {MILESTONES[key]}", ""]
        last = None
        for f in files:
            n = int(f.stem.split("-")[1])
            ph = phase(n)
            if ph != last:
                out += [f"**{ph.capitalize()}**", ""]
                last = ph
            title = re.sub(r"^\[[^\]]*\]\s*", "", plain_title(re.match(r"# (.*)\n", f.read_text()).group(1)))
            out.append(f"{n:02d}. [{title}]({f.name})")
            if n in LAST_IN_PHASE:
                out.append("")
    readme.write_text(text.rstrip("\n") + "\n" + "\n".join(out).rstrip("\n") + "\n")


def apply_generated(dest):
    """Overlay the package's generated lanes onto a specs/roadmap tree, leaving authored lanes alone."""
    for f in dest.glob("*.md"):
        if f.name == "README.md" or f.name.split("-")[0] in GENERATED_LANES:
            f.unlink()
    for f in (dest / "images").glob("*") if (dest / "images").exists() else []:
        if f.name.split("-")[0] in GENERATED_LANES:
            f.unlink()
    shutil.copytree(SRC, dest, dirs_exist_ok=True)
    compose_readme(dest)


def package_diff():
    """Files on origin/main that would change if the package specs were applied."""
    with tempfile.TemporaryDirectory() as tmp:
        current = main_tree(tmp)
        expected = Path(tmp) / "expected"
        shutil.copytree(current, expected)
        apply_generated(expected)
        return tree_diff(expected, current)


def tree_vs_main():
    with tempfile.TemporaryDirectory() as tmp:
        return tree_diff(SPECS, main_tree(tmp))


def cmd_pr(_):
    need_pkg()
    if run("git", "status", "--porcelain", cwd=REPO_DIR):
        sys.exit(f"{REPO_DIR} has uncommitted changes; clean it first")
    diff = package_diff()
    if not diff:
        return print("specs/roadmap/ on main already matches the package specs; nothing to do")
    print("differs from main:", *diff[:10], f"(+{len(diff) - 10} more)" if len(diff) > 10 else "", sep="\n  ")
    branch = f"docs/roadmap-specs-{datetime.date.today():%Y%m%d}"
    run("git", "checkout", "-q", "main", cwd=REPO_DIR)
    run("git", "pull", "-q", "--ff-only", cwd=REPO_DIR)
    run("git", "checkout", "-q", "-B", branch, cwd=REPO_DIR)
    apply_generated(SPECS)
    run("git", "add", "specs/roadmap", cwd=REPO_DIR)
    run("git", "commit", "-q", "-m", f"docs: update roadmap milestone specs\n\n{TRAILER}", cwd=REPO_DIR)
    run("git", "push", "-q", "-u", "origin", branch, cwd=REPO_DIR)
    url = run("gh", "pr", "create", "-R", REPO, "--title", "docs: update roadmap milestone specs", "--body",
              "Regenerated the Notes and AI lanes of `specs/roadmap/` from the combined roadmap. The Editor lane is authored in the repo and left untouched. Docs only. After merge, the linked GitHub issues are re-synced.",
              cwd=REPO_DIR)
    print("opened", url, "\nNext: wait for checks, merge the PR, then run `issues`.")


def project_context():
    pid = run("gh", "project", "view", PROJECT_NUMBER, "--owner", PROJECT_OWNER, "--format", "json", "--jq", ".id")
    fields = json.loads(run("gh", "project", "field-list", PROJECT_NUMBER, "--owner", PROJECT_OWNER, "--format", "json"))["fields"]
    ph = next(f for f in fields if f["name"] == "Phase")
    return pid, ph["id"], {o["name"].lower(): o["id"] for o in ph["options"]}


def ensure_lane(lane):
    """Create the lane's label and GitHub Milestone if they do not exist yet."""
    labels = json.loads(run("gh", "label", "list", "-R", REPO, "--limit", "200", "--json", "name"))
    if lane not in {l["name"] for l in labels}:
        run("gh", "label", "create", lane, "-R", REPO, "--color", "5319e7", "--description", f"{MILESTONES[lane]} lane")
    titles = run("gh", "api", f"repos/{REPO}/milestones?state=all&per_page=100", "--jq", ".[].title").split("\n")
    if MILESTONES[lane] not in titles:
        run("gh", "api", f"repos/{REPO}/milestones", "-f", f"title={MILESTONES[lane]}")


def cmd_issues(a):
    specs = load_specs()
    if tree_vs_main():
        sys.exit("specs/roadmap/ here does not match origin/main. Merge the specs PR and pull main, then retry.")
    numbers = json.loads(MAP_FILE.read_text()) if MAP_FILE.exists() else {}
    missing = [k for k in specs if k not in numbers]
    created = {}
    ctx = project_context() if missing and not a.dry_run else None
    for key in missing:  # create first so cross-links can use the new numbers
        lane, n = key.split("-")[0], int(key.split("-")[1])
        title, body = render_issue(key, specs, numbers)
        if a.dry_run:
            print(f"would create {key}: {title}")
            continue
        ensure_lane(lane)
        tmp = HERE / ".body.tmp"
        tmp.write_text(body)
        url = run("gh", "issue", "create", "-R", REPO, "--title", title, "--body-file", str(tmp), "--label",
                  f"{lane},{phase(n)},enhancement", "--milestone", MILESTONES[lane])
        tmp.unlink()
        numbers[key] = int(url.rsplit("/", 1)[1])
        created[key] = numbers[key]
        MAP_FILE.write_text(json.dumps(numbers, indent=2, sort_keys=True) + "\n")
        pid, fid, opts = ctx
        item = run("gh", "project", "item-add", PROJECT_NUMBER, "--owner", PROJECT_OWNER, "--url", url, "--format", "json", "--jq", ".id")
        run("gh", "project", "item-edit", "--id", item, "--project-id", pid, "--field-id", fid,
            "--single-select-option-id", opts[phase(n)])
        print(f"created #{numbers[key]} {key}")
    changed = 0
    for key in specs:
        if key not in numbers:
            continue
        title, body = render_issue(key, specs, numbers)
        cur = json.loads(run("gh", "issue", "view", str(numbers[key]), "-R", REPO, "--json", "title,body"))
        if cur["title"] == title and cur["body"].replace("\r\n", "\n").rstrip() == body.rstrip():
            continue
        changed += 1
        if a.dry_run:
            print(f"would update #{numbers[key]} {key}")
            continue
        tmp = HERE / ".body.tmp"
        tmp.write_text(body)
        run("gh", "issue", "edit", str(numbers[key]), "-R", REPO, "--title", title, "--body-file", str(tmp))
        tmp.unlink()
        print(f"updated #{numbers[key]} {key}")
    print(f"{len(created)} created, {changed} {'to update' if a.dry_run else 'updated'}, {len(specs) - changed - len(created)} already current")


def cmd_status(_):
    if SRC.exists():
        d = package_diff()
        print("package specs vs origin/main:", "in sync" if not d else f"{len(d)} file(s) differ, run `pr`")
    d = tree_vs_main()
    print("working tree vs origin/main:", "in sync" if not d else f"{len(d)} file(s) differ, pull main")
    if not d:
        cmd_issues(argparse.Namespace(dry_run=True))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("build").set_defaults(fn=cmd_build)
    sub.add_parser("pr").set_defaults(fn=cmd_pr)
    i = sub.add_parser("issues")
    i.add_argument("--dry-run", action="store_true")
    i.set_defaults(fn=cmd_issues)
    sub.add_parser("status").set_defaults(fn=cmd_status)
    a = p.parse_args()
    a.fn(a)
