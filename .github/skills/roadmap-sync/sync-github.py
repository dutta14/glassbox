#!/usr/bin/env python3
"""Keep the Glassbox roadmap in sync everywhere, from one source.

Source of truth: the roadmap package (default ~/GitHub/glassbox-roadmap-specs, override with
GLASSBOX_ROADMAP_PKG). Its brainstorming/*.html is merged by combined-roadmap/build-combined-roadmap.py.

    build     package HTML -> package milestone-specs/*.md   (local only)
    pr        copy package milestone-specs/ into this repo's specs/roadmap/ on a branch, open a PR
    issues    update the 20 GitHub issues (and board) to match specs/roadmap/ on origin/main
    status    show what differs between package, repo, and issues

Order matters: build -> pr -> (checks pass, merge the PR) -> issues. Issue bodies link to files
and images on main, so `issues` refuses to run until the working tree matches origin/main.
Issue numbers live in github-issues.json next to this script, keyed by lane-NN.
"""
import argparse
import datetime
import json
import os
import re
import subprocess
import sys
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
MILESTONES = {"notes": "Notes and writing", "ai": "AI"}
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
    if len(specs) != 20:
        sys.exit(f"expected 20 specs in {SPECS}, found {len(specs)}; pull main or run `build` and `pr`")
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
    body = re.sub(r"\]\(((?:notes|ai)-\d\d-[a-z0-9-]+)\.md\)", lambda m: f"]({target(m.group(1))})", body)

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


def differs_from_main(src):
    """Files that differ between the directory `src` and origin/main:specs/roadmap/."""
    run("git", "fetch", "-q", "origin", "main", cwd=REPO_DIR)
    tracked = set(run("git", "ls-tree", "-r", "--name-only", "origin/main", "specs/roadmap", cwd=REPO_DIR).split("\n")) - {""}
    local = {f"specs/roadmap/{p.relative_to(src)}" for p in src.rglob("*") if p.is_file()}
    diff = sorted(local ^ tracked)
    for rel in sorted(local & tracked):
        remote = subprocess.run(["git", "show", f"origin/main:{rel}"], cwd=REPO_DIR, capture_output=True).stdout
        if remote != (src / rel.removeprefix("specs/roadmap/")).read_bytes():
            diff.append(rel)
    return diff


def cmd_pr(_):
    need_pkg()
    if run("git", "status", "--porcelain", cwd=REPO_DIR):
        sys.exit(f"{REPO_DIR} has uncommitted changes; clean it first")
    diff = differs_from_main(SRC)
    if not diff:
        return print("specs/roadmap/ on main already matches the package specs; nothing to do")
    print("differs from main:", *diff[:10], f"(+{len(diff) - 10} more)" if len(diff) > 10 else "", sep="\n  ")
    branch = f"docs/roadmap-specs-{datetime.date.today():%Y%m%d}"
    run("git", "checkout", "-q", "main", cwd=REPO_DIR)
    run("git", "pull", "-q", "--ff-only", cwd=REPO_DIR)
    run("git", "checkout", "-q", "-B", branch, cwd=REPO_DIR)
    run("rm", "-rf", str(REPO_DIR / "specs/roadmap"))
    run("cp", "-R", str(SRC), str(SPECS))
    run("git", "add", "specs/roadmap", cwd=REPO_DIR)
    run("git", "commit", "-q", "-m", f"docs: update roadmap milestone specs\n\n{TRAILER}", cwd=REPO_DIR)
    run("git", "push", "-q", "-u", "origin", branch, cwd=REPO_DIR)
    url = run("gh", "pr", "create", "-R", REPO, "--title", "docs: update roadmap milestone specs", "--body",
              "Regenerated `specs/roadmap/` from the combined roadmap. Docs only. After merge, the linked GitHub issues are re-synced.",
              cwd=REPO_DIR)
    print("opened", url, "\nNext: wait for checks, merge the PR, then run `issues`.")


def project_context():
    pid = run("gh", "project", "view", PROJECT_NUMBER, "--owner", PROJECT_OWNER, "--format", "json", "--jq", ".id")
    fields = json.loads(run("gh", "project", "field-list", PROJECT_NUMBER, "--owner", PROJECT_OWNER, "--format", "json"))["fields"]
    ph = next(f for f in fields if f["name"] == "Phase")
    return pid, ph["id"], {o["name"].lower(): o["id"] for o in ph["options"]}


def cmd_issues(a):
    specs = load_specs()
    if differs_from_main(SPECS):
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
    print(f"{len(created)} created, {changed} {'to update' if a.dry_run else 'updated'}, {20 - changed - len(created)} already current")


def cmd_status(_):
    if SRC.exists():
        d = differs_from_main(SRC)
        print("package specs vs origin/main:", "in sync" if not d else f"{len(d)} file(s) differ, run `pr`")
    d = differs_from_main(SPECS)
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
