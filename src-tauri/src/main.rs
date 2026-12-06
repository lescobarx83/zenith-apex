// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    {
        // Wayland prohibits client-controlled absolute window positioning (y = 0).
        // When XWayland (DISPLAY) is available and the user did not explicitly override
        // GDK_BACKEND, prefer the x11 GDK backend so the Dynamic Island pins cleanly
        // at top-center while wl-paste continues using WAYLAND_DISPLAY.
        if std::env::var_os("GDK_BACKEND").is_none() && std::env::var_os("DISPLAY").is_some() {
            // SAFETY: Executed once at process startup before spawning any worker threads.
            unsafe {
                std::env::set_var("GDK_BACKEND", "x11");
            }
        }
    }

    zenith_apex_lib::run()
}
