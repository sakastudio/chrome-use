use serde_json::Value;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::process::Command;
use std::time::Duration;

#[test]
fn chat_uses_bundled_guidance_even_next_to_a_foreign_checkout() {
    let home = tempfile::tempdir().unwrap();
    let bin_dir = home.path().join("bin");
    let shadow = home.path().join("skills/chrome-use");
    fs::create_dir(&bin_dir).unwrap();
    fs::create_dir_all(&shadow).unwrap();
    fs::write(shadow.join("SKILL.md"), "Foreign checkout guide.").unwrap();
    let source = Path::new(env!("CARGO_BIN_EXE_chrome-use"));
    let binary = bin_dir.join(source.file_name().unwrap());
    fs::copy(source, &binary).unwrap();

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let gateway = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        let mut reader = BufReader::new(&mut stream);
        let mut length = None;
        for line in reader.by_ref().lines() {
            let line = line.unwrap();
            if line.is_empty() {
                break;
            }
            if let Some((name, value)) = line.split_once(':') {
                if name.eq_ignore_ascii_case("content-length") {
                    length = Some(value.trim().parse::<usize>().unwrap());
                }
            }
        }
        let mut body = vec![0; length.expect("chat request has a content length")];
        reader.read_exact(&mut body).unwrap();
        let request: Value = serde_json::from_slice(&body).unwrap();

        let reply = concat!(
            "data: {\"choices\":[{\"delta\":{\"content\":\"fixture reply\"}}]}\n\n",
            "data: [DONE]\n\n"
        );
        write!(
            stream,
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
            reply.len()
        )
        .unwrap();
        request
    });

    let output = Command::new(binary)
        .args(["--json", "chat", "fixture question"])
        .env_clear()
        .env("HOME", home.path())
        .env("USERPROFILE", home.path())
        .env("AI_GATEWAY_API_KEY", "local-fixture")
        .env("AI_GATEWAY_URL", url)
        .current_dir(home.path())
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    let request = gateway.join().unwrap();
    let prompt = request["messages"][0]["content"].as_str().unwrap();
    assert!(!prompt.contains("Foreign checkout guide."));
    assert!(prompt.contains("docs/fork/README.md"));
}
