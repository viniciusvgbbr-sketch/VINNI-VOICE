
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

pub use models::*;

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;

mod commands;
mod error;
mod models;

pub use error::{Error, Result};

#[cfg(desktop)]
use desktop::ScreenShare;
#[cfg(mobile)]
use mobile::ScreenShare;

pub trait ScreenShareExt<R: Runtime> {
    fn screen_share(&self) -> &ScreenShare<R>;
}

impl<R: Runtime, T: Manager<R>> crate::ScreenShareExt<R> for T {
    fn screen_share(&self) -> &ScreenShare<R> {
        self.state::<ScreenShare<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("screen-share")
        .invoke_handler(tauri::generate_handler![
            commands::request_permission,
            commands::start,
            commands::stop
        ])
        .setup(|app, api| {
            #[cfg(mobile)]
            let screen_share = mobile::init(app, api)?;

            #[cfg(desktop)]
            let screen_share = desktop::init(app, api)?;

            app.manage(screen_share);
            Ok(())
        })
        .build()
}
