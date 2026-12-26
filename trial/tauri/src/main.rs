// Starts the server as a child process and shows it in a window of the system's web view.
use std::{env, net::TcpStream, process::{Child, Command}, sync::Mutex, thread, time::{Duration, Instant}};
use tauri::{tray::TrayIconBuilder, webview::PageLoadEvent, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

struct Server(Mutex<Child>);

fn main() {
    let port = env::var("TRIAL_PORT").expect("TRIAL_PORT");
    let started = Instant::now();
    tauri::Builder::default()
        .setup(move |app| {
            let server = Command::new("node").arg("server/main.ts").spawn()?;
            app.manage(Server(Mutex::new(server)));
            while TcpStream::connect(format!("127.0.0.1:{port}")).is_err() {
                thread::sleep(Duration::from_millis(50));
            }
            println!("server after {:?}", started.elapsed());
            let url = format!("http://localhost:{port}/#requests").parse().unwrap();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("tsukibito")
                .inner_size(1280.0, 860.0)
                .on_page_load(move |_, payload| {
                    if matches!(payload.event(), PageLoadEvent::Finished) {
                        println!("SHELL-LOADED after {:?}", started.elapsed());
                        println!("webview {:?}", tauri::webview_version());
                    }
                })
                .build()?;
            thread::spawn(move || {
                let page = include_str!("../../page.txt").trim();
                thread::sleep(Duration::from_secs(14));
                let _ = window.eval(format!("{page}.then((v) => (window.trial = v))"));
                thread::sleep(Duration::from_secs(1));
                let _ = window.eval_with_callback("window.trial", |value| println!("PAGE {value}"));
            });
            TrayIconBuilder::new().icon(app.default_window_icon().unwrap().clone()).build(app)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("tauri")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                let _ = app.state::<Server>().0.lock().unwrap().kill();
            }
        });
}
