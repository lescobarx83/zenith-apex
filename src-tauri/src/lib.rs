mod attachments;
mod clipboard;
mod config;
mod error;
mod gemini;
mod memory;
mod tools;
mod vision;
mod window;

use config::{AppConfig, AppState};
use memory::MemoryStore;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, WindowEvent};

fn show_settings(app: &tauri::AppHandle) {
    if let Some(settings_window) = app.get_webview_window("settings") {
        let _ = settings_window.unminimize();
        let _ = settings_window.show();
        let _ = settings_window.set_focus();
    }
}

fn toggle_main_island(app: &tauri::AppHandle) {
    if let Some(main_window) = app.get_webview_window("main") {
        let is_visible = main_window.is_visible().unwrap_or(true);
        if is_visible {
            let _ = main_window.hide();
        } else {
            let _ = main_window.show();
            let _ = window::apply_island_geometry(&main_window.as_ref().window(), false);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    dotenvy::dotenv().ok();

    let app_config = AppConfig::load();
    let memory_store =
        MemoryStore::open_default().expect("failed to initialize Zenith Apex SQLite memory");
    let app_state =
        AppState::new(app_config, memory_store).expect("failed to initialize Zenith Apex state");

    tauri::Builder::default()
        .manage(app_state)
        .setup(|app| {
            if let Some(main_window) = app.get_webview_window("main") {
                let _ = window::apply_island_geometry(&main_window.as_ref().window(), false);
            }

            let open_settings_item =
                MenuItem::with_id(app, "settings", "Configuración", true, None::<&str>)?;
            let toggle_island_item = MenuItem::with_id(
                app,
                "toggle_island",
                "Mostrar / Ocultar Isla",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;

            let tray_menu =
                Menu::with_items(app, &[&open_settings_item, &toggle_island_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("zenith-apex-tray")
                .menu(&tray_menu)
                .tooltip("Zenith Apex")
                .show_menu_on_left_click(false)
                .on_menu_event(|app_handle, event| match event.id.as_ref() {
                    "settings" => show_settings(app_handle),
                    "toggle_island" => toggle_main_island(app_handle),
                    "quit" => app_handle.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_settings(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }

            tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|win, event| {
            if win.label() == "main"
                && let WindowEvent::Focused(false) = event
            {
                let _ = win.emit("zenith://island-blur", ());
            }

            if win.label() == "settings"
                && let WindowEvent::CloseRequested { api, .. } = event
            {
                let run_in_background = win
                    .app_handle()
                    .state::<AppState>()
                    .snapshot_config()
                    .run_in_background;

                if run_in_background {
                    api.prevent_close();
                    let _ = win.hide();
                } else {
                    win.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            gemini::ask_gemini,
            clipboard::preview_clipboard,
            vision::capture_screen_region,
            attachments::read_dropped_file,
            memory::get_memory_facts,
            memory::save_memory_fact,
            memory::delete_memory_fact,
            memory::get_conversation_history,
            memory::clear_conversation_history,
            tools::execute_approved_command,
            window::set_island_mode,
            window::get_runtime_status,
            window::open_settings_window,
            window::minimize_settings_window,
            window::close_settings_window,
            window::update_settings,
            window::quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Zenith Apex");
}
