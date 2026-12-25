"""After editing regs.json or mpa_allowed.json, run from the repo folder:  python3 api/regs/sync_app_copy.py
It writes the app's built-in copies (mobile/src/regs/bundled.ts and mpaBundled.ts) so the rules also work with no signal."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parents[1] / "mobile" / "src" / "regs" / "bundled.ts"
APP_MPA = HERE.parents[1] / "mobile" / "src" / "regs" / "mpaBundled.ts"
HEAD = ("// Built-in copy of api/regs/regs.json so the rules work with no signal. Made by: python3 api/regs/sync_app_copy.py\n"
        "// (a server test checks it matches). Don't edit by hand.\nimport type { RegsData } from './regs';\n\nexport const BUNDLED: RegsData = ")
HEAD_MPA = ("// Built-in copy of api/regs/mpa_allowed.json (what's allowed inside each MPA). Made by: python3 api/regs/sync_app_copy.py\n"
            "// (a server test checks it matches). Don't edit by hand.\nimport type { MpaText } from '../offline/rules';\n\nexport const MPA_BUNDLED: MpaText = ")


def render() -> str:
    return HEAD + json.dumps(json.loads((HERE / "regs.json").read_text(encoding="utf-8")), ensure_ascii=False, indent=1) + ";\n"


def render_mpa() -> str:
    d = json.loads((HERE / "mpa_allowed.json").read_text(encoding="utf-8"))
    d = {k: d[k] for k in ("checked", "allowed", "no_take_notes")}
    return HEAD_MPA + json.dumps(d, ensure_ascii=False, indent=1) + ";\n"


if __name__ == "__main__":
    APP.write_text(render(), encoding="utf-8")
    APP_MPA.write_text(render_mpa(), encoding="utf-8")
    print(f"wrote {APP} and {APP_MPA}")
