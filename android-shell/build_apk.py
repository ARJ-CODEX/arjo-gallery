#!/usr/bin/env python3
"""Build signed ARJO Gallery APK with launcher-disguise aliases.

Reuses the hardened A.R.J shell pipeline pieces (aapt2 + javac + d8 with
recursive class glob and dex assertion, zipalign, apksigner verify with
expected cert). Disguise mipmaps are generated from A.R.J's own app icons.
Secrets are only passed to apksigner via its password file, never printed.
"""
import hashlib, os, pathlib, re, shutil, subprocess, zipfile
from PIL import Image

ROOT = pathlib.Path.home() / "workspace"
REPO = ROOT / "app-audit/repos/arjo-gallery"
NB = ROOT / "native-build"
BT = NB / "toolchain/android-sdk/build-tools/35.0.0"
JAR = NB / "toolchain/android-sdk/platforms/android-35/android.jar"
JDK = NB / "toolchain/jdk21"
SIGN = ROOT / "native-signing"
EXPECTED = "9aa27638b892a5b50a9501d4039a158b54abbb75e5b633234c76dacfa7e9afdc"
WORK = NB / "tmp/gallery-disguise-build"
env = dict(os.environ, JAVA_HOME=str(JDK),
           PATH=str(JDK / "bin") + ":" + os.environ["PATH"], TMPDIR=str(NB / "tmp"))

DISGUISES = {
    "calculator": ROOT / "calcforge-lite/icon-512.png",
    "notes": ROOT / "noteforge/icon-512.png",
    "tasks": ROOT / "taskforge/icon-512.png",
    "music": ROOT / "arjo-music/icon-512.png",
    "health": ROOT / "healthforge/icon-512.png",
}
ASSETS = ["index.html", "style.css", "app.js", "guide.js", "locale-en.js",
          "manifest.json", "sw.js", "icon.png", "icon-192.png", "icon-512.png",
          "icon-maskable-512.png", "apple-touch-icon.png", "favicon.ico",
          "icon.svg", "GUIDE.md", "LICENSE", "arj-home.webp", "arj-donate.webp"]


def run(cmd):
    subprocess.run([str(c) for c in cmd], check=True, env=env)


def sha256(p):
    h = hashlib.sha256()
    h.update(pathlib.Path(p).read_bytes())
    return h.hexdigest()


def disguise_icons(res):
    for key, src in DISGUISES.items():
        icon = Image.open(src).convert("RGBA")
        for density, size in {"mdpi": 48, "hdpi": 72, "xhdpi": 96,
                              "xxhdpi": 144, "xxxhdpi": 192}.items():
            folder = res / f"mipmap-{density}"
            folder.mkdir(parents=True, exist_ok=True)
            icon.resize((size, size), Image.LANCZOS).save(folder / f"ic_disguise_{key}.png")
            icon.resize((size, size), Image.LANCZOS).save(folder / f"ic_disguise_{key}_round.png")
            fg = round(size * 108 / 48)
            canvas = Image.new("RGBA", (fg, fg), (0, 0, 0, 0))
            inner = round(fg * 0.72)
            canvas.alpha_composite(icon.resize((inner, inner), Image.LANCZOS),
                                   ((fg - inner) // 2, (fg - inner) // 2))
            canvas.save(folder / f"ic_disguise_{key}_foreground.png")
            bg = Image.new("RGBA", (fg, fg), (11, 11, 15, 255))
            bg.save(folder / f"ic_disguise_{key}_background.png")
        anydpi = res / "mipmap-anydpi-v26"
        anydpi.mkdir(parents=True, exist_ok=True)
        for suffix in ("", "_round"):
            (anydpi / f"ic_disguise_{key}{suffix}.xml").write_text(
                '<?xml version="1.0" encoding="utf-8"?>\n'
                '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
                f'    <background android:drawable="@mipmap/ic_disguise_{key}_background"/>\n'
                f'    <foreground android:drawable="@mipmap/ic_disguise_{key}_foreground"/>\n'
                '</adaptive-icon>\n')


def main():
    if WORK.exists():
        shutil.rmtree(WORK)
    WORK.mkdir(parents=True)
    # resources: existing launcher set + generated disguise set
    res = WORK / "res"
    shutil.copytree(ROOT / "native-batch-a/arjo-gallery/android/res", res)
    disguise_icons(res)
    # assets whitelist from repo source
    stage = WORK / "assets"
    stage.mkdir()
    for name in ASSETS:
        shutil.copy2(REPO / name, stage / name)
    (stage / "disguise").mkdir()
    for key in DISGUISES:
        shutil.copy2(REPO / "disguise" / f"{key}.png", stage / "disguise" / f"{key}.png")

    run([BT / "aapt2", "compile", "--dir", res, "-o", WORK / "res.zip"])
    unsigned = WORK / "unsigned.apk"
    run([BT / "aapt2", "link", "-o", unsigned, "-I", JAR,
         "--manifest", REPO / "android-shell/AndroidManifest.xml",
         "-A", stage, WORK / "res.zip"])

    classes_dir = WORK / "classes"
    classes_dir.mkdir()
    run([JDK / "bin/javac", "-source", "8", "-target", "8", "-bootclasspath", JAR,
         "-d", classes_dir, REPO / "android-shell/MainActivity.java", REPO / "android-shell/ShareProvider.java"])
    class_files = sorted(classes_dir.rglob("*.class"))
    assert len(class_files) >= 3, class_files
    expected = {"L" + str(c.relative_to(classes_dir))[:-len(".class")] + ";"
                for c in class_files}
    run([BT / "d8", "--lib", JAR, "--output", WORK, *map(str, class_files)])
    with zipfile.ZipFile(unsigned, "a", zipfile.ZIP_DEFLATED) as z:
        z.write(WORK / "classes.dex", "classes.dex")

    aligned = WORK / "aligned.apk"
    run([BT / "zipalign", "-f", "-p", "4", unsigned, aligned])
    dest = REPO / "release/ARJO-Gallery-1.0.10-android.apk"
    run([BT / "apksigner", "sign", "--ks", SIGN / "arj-release.keystore",
         "--ks-key-alias", "arj-release",
         "--ks-pass", f"file:{SIGN}/apksigner-pass.txt",
         "--key-pass", f"file:{SIGN}/apksigner-pass.txt",
         "--out", dest, aligned])
    v = subprocess.run([str(BT / "apksigner"), "verify", "--verbose", "--print-certs",
                        str(dest)], env=env, check=True, capture_output=True, text=True).stdout
    assert "Verifies" in v
    digest = [l for l in v.splitlines() if "SHA-256 digest" in l][0].split(":")[-1].strip()
    assert digest == EXPECTED, digest
    run([BT / "zipalign", "-c", "-p", "4", dest])
    badging = subprocess.run([str(BT / "aapt2"), "dump", "badging", str(dest)],
                             env=env, check=True, capture_output=True, text=True).stdout
    assert "versionCode='10010' versionName='1.0.10'" in badging, badging[:400]
    assert "application-label:'ARJO Gallery'" in badging
    xml = subprocess.run([str(BT / "aapt2"), "dump", "xmltree", str(dest),
                          "--file", "AndroidManifest.xml"],
                         env=env, check=True, capture_output=True, text=True).stdout
    for alias in ("LauncherGallery", "LauncherCalculator", "LauncherNotes",
                  "LauncherTasks", "LauncherMusic", "LauncherHealth"):
        assert alias in xml, alias
    for label in ("CalcForge Lite", "NoteForge", "TaskForge", "ARJO Music", "HealthForge"):
        assert label in xml, label
    dex_out = subprocess.run([str(BT / "dexdump"), str(WORK / "classes.dex")],
                             env=env, check=True, capture_output=True, text=True).stdout
    in_dex = {c for c in re.findall(r"Class descriptor\s+:\s+'([^']+)'", dex_out)
              if c.startswith("Lio/github/arjcodex/arjogallery/")}
    assert in_dex == expected, (expected - in_dex, in_dex - expected)
    # current web code inside APK
    with zipfile.ZipFile(dest) as z:
        assert b"LAUNCHER_DISGUISES" in z.read("assets/app.js")
        assert "assets/disguise/calculator.png" in z.namelist()
        assert "assets/locale-en.js" in z.namelist()
    print(f"APK {dest} bytes={dest.stat().st_size} sha256={sha256(dest)}")
    print(f"dex classes={sorted(in_dex)}")


if __name__ == "__main__":
    main()
