
use serde::de::DeserializeOwned;
use tauri::{plugin::PluginApi, AppHandle, Runtime};

use crate::models::*;

pub fn init<R: Runtime, C: DeserializeOwned>(
    app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> crate::Result<ScreenShare<R>> {
    Ok(ScreenShare(app.clone()))
}

pub struct ScreenShare<R: Runtime>(AppHandle<R>);

impl<R: Runtime> ScreenShare<R> {
    pub fn request_permission(&self) -> crate::Result<PermissionResponse> {
        Ok(PermissionResponse {
            authorized: false,
        })
    }

    pub fn start(
        &self,
        _server_url: String,
        _token: String,
    ) -> crate::Result<StartResponse> {
        Ok(StartResponse {
            started: false,
        })
    }

    pub fn stop(&self) -> crate::Result<StopResponse> {
        Ok(StopResponse {
            stopped: true,
        })
    }
}
