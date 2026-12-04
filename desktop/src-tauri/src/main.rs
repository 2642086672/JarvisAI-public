// Prevents an extra console window on Windows in release builds. Debug builds keep
// it so `println!` and panics stay visible while developing.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    jarvis_desktop_lib::run()
}
