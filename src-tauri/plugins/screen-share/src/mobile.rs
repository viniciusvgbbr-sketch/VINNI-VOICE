
use serde::{de::DeserializeOwned, Serialize};
use tauri::{
    plugin::{PluginApi, PluginHandle},
    AppHandle, Runtime,
};

use crate::models::*;

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_screen_share);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StartRequest {
    server_url: String,
    token: String,
}

pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> crate::Result<ScreenShare<R>> {
    #[cfg(target_os = "android")]
    let handle =
        api.register_android_plugin("com.vinni.voice.screen_share", "ExamplePlugin")?;

    #[cfg(target_os = "ios")]
    let handle = api.register_ios_plugin(init_plugin_screen_share)?;

    Ok(ScreenShare(handle))
}

pub struct ScreenShare<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> ScreenShare<R> {
    pub fn request_permission(&self) -> crate::Result<PermissionResponse> {
        self.0
            .run_mobile_plugin("requestPermission", ())
            .map_err(Into::into)
    }

    pub fn start(
        &self,
        server_url: String,
        token: String,
    ) -> crate::Result<StartResponse> {
        let request = StartRequest { server_url, token };

        self.0
            .run_mobile_plugin("start", request)
            .map_err(Into::into)
    }

    pub fn stop(&self) -> crate::Result<StopResponse> {
        self.0
            .run_mobile_plugin("stop", ())
            .map_err(Into::into)
    }
}
