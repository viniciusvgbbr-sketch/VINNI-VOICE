
use tauri::{AppHandle, command, Runtime};

use crate::models::*;
use crate::Result;
use crate::ScreenShareExt;

#[command]
pub(crate) async fn request_permission<R: Runtime>(
    app: AppHandle<R>,
) -> Result<PermissionResponse> {
    app.screen_share().request_permission()
}

#[command]
pub(crate) async fn start<R: Runtime>(
    app: AppHandle<R>,
    server_url: String,
    token: String,
) -> Result<StartResponse> {
    app.screen_share().start(server_url, token)
}

#[command]
pub(crate) async fn stop<R: Runtime>(
    app: AppHandle<R>,
) -> Result<StopResponse> {
    app.screen_share().stop()
}
