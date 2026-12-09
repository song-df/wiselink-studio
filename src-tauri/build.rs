use std::{fs, path::Path};
fn main() {
    let pages = Path::new("target/pages");
    fs::create_dir_all(pages).unwrap();
    for name in [
        "loading.html",
        "member.html",
        "member.css",
        "ui-font.css",
        "member-ui.js",
        "Studio.png",
    ] {
        let source = Path::new("../app").join(name);
        println!("cargo:rerun-if-changed={}", source.display());
        fs::copy(
            source,
            pages.join(if name == "loading.html" {
                "index.html"
            } else {
                name
            }),
        )
        .unwrap();
    }
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["member_action", "account", "window_action"]),
    ))
    .unwrap();
}
