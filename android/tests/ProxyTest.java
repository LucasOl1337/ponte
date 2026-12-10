package app.ponte.omarchy;

import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import javax.net.ssl.*;

public final class ProxyTest {
    static int checks;
    static void check(boolean condition, String description) { if (!condition) throw new AssertionError(description); checks++; }
    static final class Remote implements AutoCloseable {
        final HttpsServer server;
        final AtomicInteger hits = new AtomicInteger();
        final AtomicReference<String> auth = new AtomicReference<>();
        final AtomicReference<String> origin = new AtomicReference<>();
        final AtomicReference<String> referer = new AtomicReference<>();
        final AtomicReference<String> language = new AtomicReference<>();
        final AtomicReference<String> acceptEncoding = new AtomicReference<>();
        final AtomicReference<String> ifNoneMatch = new AtomicReference<>();
        final AtomicReference<String> method = new AtomicReference<>();
        final AtomicReference<String> target = new AtomicReference<>();
        final AtomicReference<byte[]> body = new AtomicReference<>();
        final AtomicBoolean redirect = new AtomicBoolean();
        final CountDownLatch streamOpened = new CountDownLatch(1);
        final CountDownLatch releaseStream = new CountDownLatch(1);
        final ExecutorService workers = Executors.newCachedThreadPool(r -> { Thread t = new Thread(r); t.setDaemon(true); return t; });
        Remote(Path store) throws Exception {
            KeyStore keys = KeyStore.getInstance("PKCS12");
            try (InputStream input = Files.newInputStream(store)) { keys.load(input, "test-only".toCharArray()); }
            KeyManagerFactory km = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()); km.init(keys, "test-only".toCharArray());
            SSLContext tls = SSLContext.getInstance("TLS"); tls.init(km.getKeyManagers(), null, null);
            server = HttpsServer.create(new InetSocketAddress("127.0.0.1", 0), 8);
            server.setHttpsConfigurator(new HttpsConfigurator(tls)); server.setExecutor(workers);
            server.createContext("/", exchange -> {
                hits.incrementAndGet(); auth.set(exchange.getRequestHeaders().getFirst("Authorization"));
                origin.set(exchange.getRequestHeaders().getFirst("Origin")); referer.set(exchange.getRequestHeaders().getFirst("Referer"));
                language.set(exchange.getRequestHeaders().getFirst("Accept-Language"));
                acceptEncoding.set(exchange.getRequestHeaders().getFirst("Accept-Encoding"));
                ifNoneMatch.set(exchange.getRequestHeaders().getFirst("If-None-Match"));
                method.set(exchange.getRequestMethod()); target.set(exchange.getRequestURI().toString());
                body.set(exchange.getRequestBody().readAllBytes());
                if (redirect.get()) { exchange.getResponseHeaders().set("Location", "/api/audio"); exchange.sendResponseHeaders(302, -1); exchange.close(); return; }
                if (exchange.getRequestURI().getPath().equals("/api/stream")) {
                    exchange.getResponseHeaders().set("Content-Type", "multipart/x-mixed-replace; boundary=ponte-frame");
                    exchange.sendResponseHeaders(200, 0);
                    try (OutputStream output = exchange.getResponseBody()) {
                        output.write("first-frame".getBytes(StandardCharsets.UTF_8)); output.flush(); streamOpened.countDown();
                        try { releaseStream.await(5, TimeUnit.SECONDS); } catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
                        output.write("next-frame".getBytes(StandardCharsets.UTF_8)); output.flush();
                    } catch (IOException expectedOnCancel) { }
                    return;
                }
                if (exchange.getRequestURI().getPath().equals("/app.js")) {
                    exchange.getResponseHeaders().set("ETag", "W/\"v1\""); exchange.getResponseHeaders().set("Cache-Control", "no-cache");
                    exchange.getResponseHeaders().set("Vary", "Accept-Encoding, Accept-Language");
                    if ("W/\"v1\"".equals(exchange.getRequestHeaders().getFirst("If-None-Match"))) { exchange.sendResponseHeaders(304, -1); exchange.close(); return; }
                    byte[] script = STATIC_SCRIPT.getBytes(StandardCharsets.UTF_8);
                    String accepted = exchange.getRequestHeaders().getFirst("Accept-Encoding");
                    if (accepted != null && accepted.contains("gzip")) {
                        ByteArrayOutputStream packed = new ByteArrayOutputStream();
                        try (java.util.zip.GZIPOutputStream zip = new java.util.zip.GZIPOutputStream(packed)) { zip.write(script); }
                        script = packed.toByteArray(); exchange.getResponseHeaders().set("Content-Encoding", "gzip");
                    }
                    exchange.getResponseHeaders().set("Content-Type", "text/javascript"); exchange.sendResponseHeaders(200, script.length);
                    try (OutputStream output = exchange.getResponseBody()) { output.write(script); }
                    return;
                }
                byte[] bytes = "{\"ok\":true}".getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json"); exchange.sendResponseHeaders(200, bytes.length);
                try (OutputStream output = exchange.getResponseBody()) { output.write(bytes); }
            });
            server.start();
        }
        URI uri(String host) { return URI.create("https://" + host + ":" + server.getAddress().getPort()); }
        public void close() { releaseStream.countDown(); server.stop(0); workers.shutdownNow(); }
    }

    static final String STATIC_SCRIPT = "const ponte = 'static';\n".repeat(64);
    /** Static files cross the tailnet compressed and are revalidated, not refetched. */
    static void staticRevalidation(LoopbackProxy proxy, Remote remote) throws Exception {
        HttpURLConnection plain = (HttpURLConnection) new URL(proxy.origin() + "/app.js").openConnection();
        plain.setRequestProperty("Accept-Encoding", "identity");
        check(plain.getResponseCode() == 200 && "identity".equals(remote.acceptEncoding.get()), "identity request stays identity upstream");
        check(plain.getHeaderField("Content-Encoding") == null && new String(plain.getInputStream().readAllBytes(), StandardCharsets.UTF_8).equals(STATIC_SCRIPT), "identity body unchanged");
        plain.disconnect();
        HttpURLConnection packed = (HttpURLConnection) new URL(proxy.origin() + "/app.js").openConnection();
        packed.setRequestProperty("Accept-Encoding", "gzip, deflate");
        check(packed.getResponseCode() == 200 && "gzip, deflate".equals(remote.acceptEncoding.get()), "WebView Accept-Encoding reaches the server");
        check("gzip".equals(packed.getHeaderField("Content-Encoding")), "Content-Encoding reaches the WebView");
        check("W/\"v1\"".equals(packed.getHeaderField("ETag")) && "no-cache".equals(packed.getHeaderField("Cache-Control")), "validator and cache policy reach the WebView");
        check(packed.getHeaderField("Vary") != null && packed.getHeaderField("Vary").contains("Accept-Encoding"), "Vary reaches the WebView");
        try (InputStream body = new java.util.zip.GZIPInputStream(packed.getInputStream())) {
            check(new String(body.readAllBytes(), StandardCharsets.UTF_8).equals(STATIC_SCRIPT), "compressed bytes are copied, not decoded twice");
        }
        packed.disconnect();
        String cached = raw(proxy, request(proxy, "GET", "/app.js", "If-None-Match: W/\"v1\"\r\n"));
        check("W/\"v1\"".equals(remote.ifNoneMatch.get()), "If-None-Match reaches the server");
        check(cached.startsWith("HTTP/1.1 304") && cached.toLowerCase(Locale.ROOT).contains("\r\netag: w/\"v1\"\r\n") && cached.endsWith("Content-Length: 0\r\n\r\n"), "304 relayed without a body");
        raw(proxy, request(proxy, "GET", "/api/state", ""));
        check("identity".equals(remote.acceptEncoding.get()) && remote.ifNoneMatch.get() == null, "no encoding unless the WebView asked for it");
    }

    static String raw(LoopbackProxy proxy, String request) throws Exception {
        URI origin = URI.create(proxy.origin());
        try (Socket socket = new Socket("127.0.0.1", origin.getPort())) {
            socket.setSoTimeout(5000);
            socket.getOutputStream().write(request.getBytes(StandardCharsets.ISO_8859_1));
            socket.getOutputStream().flush();
            return new String(socket.getInputStream().readAllBytes(), StandardCharsets.ISO_8859_1);
        }
    }
    static String request(LoopbackProxy proxy, String method, String target, String headers) {
        return method + " " + target + " HTTP/1.1\r\nHost: " + URI.create(proxy.origin()).getAuthority() + "\r\n" + headers + "\r\n";
    }
    static LoopbackProxy proxy(Remote remote, Path cert, String host) throws Exception {
        try (InputStream input = Files.newInputStream(cert)) { return new LoopbackProxy(remote.uri(host), input, 0); }
    }
    static void imageRoutes(LoopbackProxy proxy, Remote remote) throws Exception {
        String item = "/api/images/20260928-101500-0a0b0c0d";
        String[][] allowed = {
            {"GET", "/api/images", ""}, {"GET", item, ""}, {"DELETE", item, ""},
            {"POST", item + "/copy", ""}, {"POST", item + "/paste", "{\"terminal\":\"0123456789abcdef01234567\"}"}
        };
        for (String[] route : allowed) {
            int before = remote.hits.get();
            String headers = "Authorization: Bearer image-test-only\r\nOrigin: " + proxy.origin() + "\r\nContent-Type: application/json\r\nContent-Length: " + route[2].length() + "\r\n";
            String response = raw(proxy, request(proxy, route[0], route[1], headers) + route[2]);
            check(response.startsWith("HTTP/1.1 200"), "image route forwarded: " + route[0] + " " + route[1]);
            check(remote.hits.get() == before + 1 && route[0].equals(remote.method.get()) && route[1].equals(remote.target.get()), "image method and target preserved");
            check(Arrays.equals(route[2].getBytes(StandardCharsets.UTF_8), remote.body.get()), "image request bytes preserved");
        }
        int before = remote.hits.get();
        String[][] denied = {
            {"PUT", "/api/images"}, {"DELETE", "/api/images"}, {"POST", item}, {"GET", item + "/copy"}, {"DELETE", item + "/copy"},
            {"POST", item + "/open"}, {"GET", "/api/images/"}, {"GET", "/api/images/../token"},
            {"GET", "/api/images/20260928-101500-0A0B0C0D"}, {"GET", "/api/images/20260928-101500-0a0b0c0d.png"},
            {"POST", "/api/images/2026092-101500-0a0b0c0d/copy"}, {"GET", "/__ponte_shared/abc"}
        };
        for (String[] route : denied) check(raw(proxy, request(proxy, route[0], route[1], "")).startsWith("HTTP/1.1 404"), "unlisted image method/path/ID denied: " + route[0] + " " + route[1]);
        check(remote.hits.get() == before, "denied image requests never reach upstream");
        HttpURLConnection upload = (HttpURLConnection) new URL(proxy.origin() + "/api/images").openConnection();
        byte[] image = new byte[3 * 1024 * 1024]; new Random(6).nextBytes(image); image[0] = (byte) 0x89; image[1] = 'P'; image[2] = 'N'; image[3] = 'G';
        upload.setRequestMethod("POST"); upload.setDoOutput(true); upload.setFixedLengthStreamingMode(image.length);
        upload.setRequestProperty("Content-Type", "image/png"); upload.setReadTimeout(5000);
        try (OutputStream output = upload.getOutputStream()) { output.write(image); }
        check(upload.getResponseCode() == 200 && Arrays.equals(image, remote.body.get()), "image bytes stream unchanged"); upload.disconnect();
    }
    static void agentRoutes(LoopbackProxy proxy, Remote remote) throws Exception {
        String agent = "/api/agents/p-56788-58269", window = "/api/agents/w-5a3f0c";
        String[][] allowed = {
            {"GET", "/api/agents", ""}, {"GET", agent + "/transcript", ""}, {"GET", window + "/transcript?lang=pt", ""},
            {"POST", agent + "/reply", "{\"text\":\"sim\"}"}
        };
        for (String[] route : allowed) {
            int before = remote.hits.get();
            String headers = "Authorization: Bearer agent-test-only\r\nContent-Type: application/json\r\nContent-Length: " + route[2].length() + "\r\n";
            check(raw(proxy, request(proxy, route[0], route[1], headers) + route[2]).startsWith("HTTP/1.1 200"), "agent route forwarded: " + route[0] + " " + route[1]);
            check(remote.hits.get() == before + 1 && route[0].equals(remote.method.get()) && route[1].equals(remote.target.get()), "agent method and target preserved");
        }
        int before = remote.hits.get();
        String[][] denied = {
            {"POST", "/api/agents"}, {"DELETE", agent}, {"GET", agent}, {"GET", agent + "/reply"}, {"POST", agent + "/transcript"},
            {"GET", "/api/agents/"}, {"GET", "/api/agents/p-1/transcript"}, {"GET", "/api/agents/x-1-2/transcript"},
            {"GET", "/api/agents/w-5A3F/transcript"}, {"GET", "/api/agents/p-1-2/transcript/"}, {"GET", "/api/agents/../state"}
        };
        for (String[] route : denied) check(raw(proxy, request(proxy, route[0], route[1], "")).startsWith("HTTP/1.1 404"), "unlisted agent method/path/ID denied: " + route[0] + " " + route[1]);
        check(remote.hits.get() == before, "denied agent requests never reach upstream");
    }
    static void terminalRoutes(LoopbackProxy proxy, Remote remote) throws Exception {
        String item = "/api/terminals/0123456789abcdef01234567";
        String[][] allowed = {
            {"GET", "/api/terminals", ""}, {"GET", item + "?lang=pt", ""},
            {"POST", "/api/terminals", "{\"cols\":80,\"rows\":24}"},
            {"POST", item + "/input", "{\"text\":\"printf hello;\"}"},
            {"POST", item + "/resize", "{\"cols\":40,\"rows\":16}"}, {"POST", item + "/open", "{}"}, {"DELETE", item, ""}
        };
        for (String[] route : allowed) {
            int before = remote.hits.get();
            String headers = "Authorization: Bearer terminal-test-only\r\nOrigin: " + proxy.origin() + "\r\nContent-Type: application/json\r\nContent-Length: " + route[2].length() + "\r\n";
            String response = raw(proxy, request(proxy, route[0], route[1], headers) + route[2]);
            check(response.startsWith("HTTP/1.1 200"), "terminal route forwarded: " + route[0] + " " + route[1]);
            check(remote.hits.get() == before + 1 && route[0].equals(remote.method.get()) && route[1].equals(remote.target.get()), "terminal method and target preserved");
            check(Arrays.equals(route[2].getBytes(StandardCharsets.UTF_8), remote.body.get()), "terminal request bytes preserved, DELETE remains empty");
            check("Bearer terminal-test-only".equals(remote.auth.get()) && remote.origin.get() == null, "terminal bearer preserved and loopback Origin removed");
        }
        int before = remote.hits.get();
        String[][] denied = {
            {"HEAD", "/api/terminals"}, {"PUT", "/api/terminals"}, {"DELETE", "/api/terminals"}, {"GET", "/api/terminals/0123456789abcdef01234567/open"},
            {"POST", item}, {"PATCH", item}, {"HEAD", item}, {"OPTIONS", item},
            {"GET", item + "/input"}, {"GET", item + "/resize"}, {"DELETE", item + "/input"},
            {"POST", item + "/play"}, {"POST", item + "/input/"},
            {"GET", "/api/terminals/"}, {"GET", item + "/"}, {"GET", "/api/terminals-extra"},
            {"GET", "/api/terminals/0123456789ABCDEF01234567"},
            {"GET", "/api/terminals/0123456789abcdef0123456"},
            {"GET", "/api/terminals/0123456789abcdef012345678"},
            {"POST", "/api/terminals/gggggggggggggggggggggggg/input"},
            {"DELETE", "/api/terminals/not-a-managed-id"},
            {"GET", item + ";kill-server"}, {"GET", "/api/terminals/../state"}
        };
        for (String[] route : denied) check(raw(proxy, request(proxy, route[0], route[1], "")).startsWith("HTTP/1.1 404"), "unlisted terminal method/path/ID denied: " + route[0] + " " + route[1]);
        for (String path : new String[]{"/api/terminals/%30" + "1".repeat(23), item + "%2finput", item + "#fragment"}) {
            check(raw(proxy, request(proxy, "GET", path, "")).startsWith("HTTP/1.1 400"), "encoded or fragmented terminal path denied");
        }
        check(raw(proxy, request(proxy, "DELETE", item, "Content-Length: 1\r\n") + "x").startsWith("HTTP/1.1 400"), "DELETE terminal with a body is rejected");
        check(raw(proxy, request(proxy, "DELETE", item, "Transfer-Encoding: chunked\r\n") + "0\r\n\r\n").startsWith("HTTP/1.1 400"), "DELETE terminal with transfer encoding is rejected");
        check(raw(proxy, request(proxy, "POST", item + "/input", "Origin: https://evil.example\r\n")).startsWith("HTTP/1.1 403"), "terminal Origin guard still applies");
        check(remote.hits.get() == before, "denied terminal requests never reach upstream");

        HttpURLConnection unicode = (HttpURLConnection) new URL(proxy.origin() + item + "/input").openConnection();
        byte[] text = "{\"text\":\"ação; $(literal)\"}".getBytes(StandardCharsets.UTF_8);
        unicode.setRequestMethod("POST"); unicode.setDoOutput(true); unicode.setFixedLengthStreamingMode(text.length);
        unicode.setRequestProperty("Content-Type", "application/json"); unicode.setReadTimeout(5000);
        try (OutputStream output = unicode.getOutputStream()) { output.write(text); }
        check(unicode.getResponseCode() == 200 && Arrays.equals(text, remote.body.get()), "terminal Unicode JSON bytes stream unchanged");
        unicode.disconnect();
    }
    static void powerAndRegionRoutes(LoopbackProxy proxy, Remote remote) throws Exception {
        String[][] allowed = {
            {"GET", "/api/power", ""},
            {"POST", "/api/power", "{\"type\":\"power.sleep\"}"},
            {"GET", "/api/screenshot?monitor=DP-1&scale=1", ""}
        };
        for (String[] route : allowed) {
            int before = remote.hits.get();
            String headers = "Authorization: Bearer power-test-only\r\nOrigin: " + proxy.origin() + "\r\nContent-Type: application/json\r\nContent-Length: " + route[2].length() + "\r\n";
            String response = raw(proxy, request(proxy, route[0], route[1], headers) + route[2]);
            check(response.startsWith("HTTP/1.1 200"), "power/region route forwarded: " + route[0] + " " + route[1]);
            check(remote.hits.get() == before + 1 && route[0].equals(remote.method.get()) && route[1].equals(remote.target.get()), "power/region method and target preserved");
            check(Arrays.equals(route[2].getBytes(StandardCharsets.UTF_8), remote.body.get()), "power/region request bytes preserved");
            check("Bearer power-test-only".equals(remote.auth.get()) && remote.origin.get() == null, "power/region bearer preserved and loopback Origin removed");
        }
        String region = "/api/stream?monitor=DP-1&fps=10&scale=0.5&x=100&y=80&w=640&h=360";
        HttpURLConnection live = (HttpURLConnection) new URL(proxy.origin() + region).openConnection();
        live.setRequestProperty("Authorization", "Bearer power-test-only");
        live.setReadTimeout(3000);
        try (InputStream input = live.getInputStream()) {
            check(input.read() == 'f', "live region query is accepted");
            check(region.equals(remote.target.get()), "live region query string is forwarded unchanged");
        }
        live.disconnect();
        int before = remote.hits.get();
        String[][] denied = {
            {"GET", "/api/powerx"}, {"POST", "/api/powerx"},
            {"GET", "/api/power/"}, {"POST", "/api/power/"},
            {"PUT", "/api/power"}, {"DELETE", "/api/power"}, {"HEAD", "/api/power"},
            {"GET", "/api/powers"}, {"POST", "/api/power-sleep"}, {"GET", "/api/power/sleep"}
        };
        for (String[] route : denied) check(raw(proxy, request(proxy, route[0], route[1], "")).startsWith("HTTP/1.1 404"), "unlisted power method/path denied: " + route[0] + " " + route[1]);
        check(remote.hits.get() == before, "denied power requests never reach upstream");
    }

    static void appModuleRoutes(LoopbackProxy proxy, Remote remote) throws Exception {
        String[][] allowed = {
            {"GET", "/app/foo-bar.js"},
            {"HEAD", "/app/foo-bar.js"},
            {"GET", "/app/foo-bar.js?v=0.1.0-alpha.56"},
            {"GET", "/app/screen-stream.js"},
            {"GET", "/app/future-mod-2.js"},
        };
        for (String[] route : allowed) {
            int before = remote.hits.get();
            check(raw(proxy, request(proxy, route[0], route[1], "")).startsWith("HTTP/1.1 200"), "app module route allowed: " + route[0] + " " + route[1]);
            check(remote.hits.get() == before + 1 && route[0].equals(remote.method.get()) && route[1].equals(remote.target.get()), "app module method and target preserved");
        }
        int before = remote.hits.get();
        String[][] denied = {
            {"GET", "/app/../etc/passwd"},
            {"GET", "/app/sub/x.js"},
            {"GET", "/app/.hidden.js"},
            {"GET", "/app/..js"},
            {"GET", "/app/FOO.js"},
            {"GET", "/app/foo-bar.css"},
            {"GET", "/app/"},
            {"GET", "/app/.js"},
            {"POST", "/app/foo-bar.js"},
            {"DELETE", "/app/foo-bar.js"},
        };
        for (String[] route : denied) {
            check(raw(proxy, request(proxy, route[0], route[1], "")).startsWith("HTTP/1.1 404"), "invalid app module path/method denied: " + route[0] + " " + route[1]);
        }
        check(raw(proxy, request(proxy, "GET", "/app/%2e%2e/etc/passwd", "")).startsWith("HTTP/1.1 400"), "encoded app module traversal denied");
        check(remote.hits.get() == before, "denied app module requests never reach upstream");
    }

    /** An upstream that answers the WebSocket upgrade with 101 and echoes what follows. */
    static final class EchoUpstream implements AutoCloseable {
        final SSLServerSocket server;
        final AtomicReference<String> head = new AtomicReference<>();
        EchoUpstream(Path store) throws Exception {
            KeyStore keys = KeyStore.getInstance("PKCS12");
            try (InputStream input = Files.newInputStream(store)) { keys.load(input, "test-only".toCharArray()); }
            KeyManagerFactory km = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()); km.init(keys, "test-only".toCharArray());
            SSLContext tls = SSLContext.getInstance("TLS"); tls.init(km.getKeyManagers(), null, null);
            server = (SSLServerSocket) tls.getServerSocketFactory().createServerSocket(0, 4, InetAddress.getByName("127.0.0.1"));
            Thread thread = new Thread(() -> {
                try (Socket socket = server.accept()) {
                    InputStream input = socket.getInputStream(); OutputStream output = socket.getOutputStream();
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    while (!bytes.toString("ISO-8859-1").endsWith("\r\n\r\n")) { int value = input.read(); if (value < 0) return; bytes.write(value); }
                    head.set(bytes.toString("ISO-8859-1"));
                    output.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: test\r\n\r\n".getBytes(StandardCharsets.ISO_8859_1));
                    output.write(new byte[]{(byte) 0x82, 3, 1, 2, 3}); output.flush();
                    byte[] buffer = new byte[4096]; int count;
                    while ((count = input.read(buffer)) != -1) { output.write(buffer, 0, count); output.flush(); }
                } catch (IOException closed) { }
            });
            thread.setDaemon(true); thread.start();
        }
        URI uri() { return URI.create("https://127.0.0.1:" + server.getLocalPort()); }
        public void close() throws IOException { server.close(); }
    }
    static final String UPGRADE = "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n";
    /** The remote desktop video: a pinned TLS tunnel that copies the WebSocket bytes both ways. */
    static void rdTunnel(Path fixtures) throws Exception {
        try (EchoUpstream upstream = new EchoUpstream(fixtures.resolve("good.p12"));
             InputStream cert = Files.newInputStream(fixtures.resolve("good.crt"));
             LoopbackProxy proxy = new LoopbackProxy(upstream.uri(), cert, 0);
             Socket socket = new Socket("127.0.0.1", URI.create(proxy.origin()).getPort())) {
            socket.setSoTimeout(5000);
            socket.getOutputStream().write(request(proxy, "GET", "/api/rd?monitor=DP-3", UPGRADE + "Origin: " + proxy.origin() + "\r\n").getBytes(StandardCharsets.ISO_8859_1));
            socket.getOutputStream().flush();
            InputStream input = socket.getInputStream();
            ByteArrayOutputStream head = new ByteArrayOutputStream();
            while (!head.toString("ISO-8859-1").endsWith("\r\n\r\n")) { int value = input.read(); check(value >= 0, "the 101 arrives"); head.write(value); }
            check(head.toString("ISO-8859-1").startsWith("HTTP/1.1 101"), "the server's 101 reaches the WebView");
            String sent = upstream.head.get();
            check(sent.startsWith("GET /api/rd?monitor=DP-3 HTTP/1.1\r\n") && sent.contains("\r\nHost: " + upstream.uri().getAuthority() + "\r\n"), "upgrade goes to the PC with its own Host");
            check(sent.contains("Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n") && !sent.toLowerCase(Locale.ROOT).contains("origin:"), "the key is kept, the local Origin is not");
            byte[] frame = new byte[5];
            for (int read = 0; read < 5; ) read += input.read(frame, read, 5 - read);
            check(frame[0] == (byte) 0x82 && frame[4] == 3, "the first binary frame comes through untouched");
            socket.getOutputStream().write(new byte[]{9, 8, 7}); socket.getOutputStream().flush();
            byte[] echo = new byte[3];
            for (int read = 0; read < 3; ) read += input.read(echo, read, 3 - read);
            check(echo[0] == 9 && echo[2] == 7, "and the page's messages go up");
        }
        try (EchoUpstream upstream = new EchoUpstream(fixtures.resolve("wrong.p12"));
             InputStream cert = Files.newInputStream(fixtures.resolve("good.crt"));
             LoopbackProxy proxy = new LoopbackProxy(upstream.uri(), cert, 0)) {
            check(raw(proxy, request(proxy, "GET", "/api/rd", UPGRADE)).startsWith("HTTP/1.1 502 proxy_certificate"), "the tunnel keeps the pin");
            check(upstream.head.get() == null, "nothing is sent to a PC outside the pin");
        }
        try (Remote remote = new Remote(fixtures.resolve("good.p12")); LoopbackProxy proxy = proxy(remote, fixtures.resolve("good.crt"), "127.0.0.1")) {
            check(raw(proxy, request(proxy, "GET", "/api/rd", "")).startsWith("HTTP/1.1 400"), "/api/rd only as a WebSocket");
            check(raw(proxy, request(proxy, "GET", "/api/state", UPGRADE)).startsWith("HTTP/1.1 400"), "no WebSocket anywhere else");
            check(raw(proxy, request(proxy, "GET", "/api/rd", "Upgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: bad\r\n")).startsWith("HTTP/1.1 400"), "a malformed key is refused");
            check(remote.hits.get() == 0, "refused upgrades never reach the PC");
        }
    }

    public static void main(String[] args) throws Exception {
        Path fixtures = Paths.get(args[0]);
        try (Remote remote = new Remote(fixtures.resolve("good.p12"))) {
            int port;
            try (LoopbackProxy first = proxy(remote, fixtures.resolve("good.crt"), "127.0.0.1")) {
                port = URI.create(first.origin()).getPort();
                check(raw(first, request(first, "GET", "/api/state", "")).startsWith("HTTP/1.1 200"), "first Activity serves a request before recreation");
                boolean occupied = false;
                try (InputStream cert = Files.newInputStream(fixtures.resolve("good.crt"));
                     LoopbackProxy duplicate = new LoopbackProxy(remote.uri("127.0.0.1"), cert, port)) {
                    throw new AssertionError("a live listener must keep exclusive ownership of its port");
                } catch (BindException expected) { occupied = true; }
                check(occupied, "another listener cannot share the live loopback port");
            }
            try (InputStream cert = Files.newInputStream(fixtures.resolve("good.crt"));
                 LoopbackProxy recreated = new LoopbackProxy(remote.uri("127.0.0.1"), cert, port)) {
                check(raw(recreated, request(recreated, "GET", "/api/state", "")).startsWith("HTTP/1.1 200"), "recreated Activity immediately serves the same origin after a completed request");
            }
        }
        try (Remote remote = new Remote(fixtures.resolve("good.p12")); LoopbackProxy proxy = proxy(remote, fixtures.resolve("good.crt"), "127.0.0.1")) {
            check(proxy.isLoopbackBound(), "listener must bind loopback only");
            String response = raw(proxy, request(proxy, "GET", "/api/state", ""));
            check(response.startsWith("HTTP/1.1 200"), "trusted TLS forwards GET");
            check(remote.auth.get() == null, "proxy must never inject an auth token");
            response = raw(proxy, request(proxy, "GET", "/api/state", "Authorization: Bearer test-only\r\nOrigin: " + proxy.origin() + "\r\nReferer: " + proxy.origin() + "/\r\n"));
            check(response.startsWith("HTTP/1.1 200"), "same-origin request accepted");
            check("Bearer test-only".equals(remote.auth.get()), "bearer preserved exactly");
            check(remote.origin.get() == null && remote.referer.get() == null, "local Origin and Referer removed upstream");
            terminalRoutes(proxy, remote);
            imageRoutes(proxy, remote);
            staticRevalidation(proxy, remote);
            agentRoutes(proxy, remote);
            powerAndRegionRoutes(proxy, remote);
            appModuleRoutes(proxy, remote);
            check(raw(proxy, request(proxy, "GET", "/api/state", "Origin: https://evil.example\r\n")).startsWith("HTTP/1.1 403"), "foreign Origin denied");
            check(raw(proxy, "GET /api/state HTTP/1.1\r\nHost: evil.example\r\n\r\n").startsWith("HTTP/1.1 403"), "foreign Host denied");
            check(raw(proxy, request(proxy, "GET", "https://evil.example/", "")).startsWith("HTTP/1.1 400"), "absolute URL denied");
            check(raw(proxy, request(proxy, "GET", "/../secret", "")).startsWith("HTTP/1.1 404"), "unlisted path denied");
            check(raw(proxy, request(proxy, "GET", "/%2e%2e/secret", "")).startsWith("HTTP/1.1 400"), "encoded path denied");
            check(raw(proxy, request(proxy, "DELETE", "/api/audio", "")).startsWith("HTTP/1.1 404"), "unlisted method denied");
            check(raw(proxy, request(proxy, "POST", "/api/audio", "Content-Length: 27262977\r\n")).startsWith("HTTP/1.1 413"), "body limit enforced before reading");
            check(raw(proxy, request(proxy, "POST", "/api/audio", "Transfer-Encoding: chunked\r\n")).startsWith("HTTP/1.1 400"), "request smuggling TE denied");
            check(raw(proxy, request(proxy, "POST", "/api/audio", "Content-Length: 1\r\nContent-Length: 2\r\n")).startsWith("HTTP/1.1 400"), "duplicate framing denied");
            check(raw(proxy, request(proxy, "GET", "/api/state", "X-Large: " + "a".repeat(17000) + "\r\n")).startsWith("HTTP/1.1 431"), "header cap enforced");
            HttpURLConnection upload = (HttpURLConnection) new URL(proxy.origin() + "/api/audio").openConnection();
            byte[] audio = new byte[256 * 1024]; new Random(4).nextBytes(audio);
            upload.setRequestMethod("POST"); upload.setDoOutput(true); upload.setFixedLengthStreamingMode(audio.length);
            upload.setRequestProperty("Content-Type", "audio/webm"); upload.setReadTimeout(5000);
            try (OutputStream output = upload.getOutputStream()) { output.write(audio); }
            check(upload.getResponseCode() == 200 && Arrays.equals(audio, remote.body.get()), "audio bytes stream unchanged"); upload.disconnect();
            remote.redirect.set(true); int before = remote.hits.get();
            check(raw(proxy, request(proxy, "GET", "/api/state", "")).startsWith("HTTP/1.1 502"), "redirect rejected");
            check(remote.hits.get() == before + 1, "redirect target never requested");
            String englishError = raw(proxy, request(proxy, "GET", "/api/state", ""));
            check(englishError.contains("The PC tried to redirect") && englishError.contains("proxy_redirect"), "native errors default to English with a stable code");
            String portugueseError = raw(proxy, request(proxy, "GET", "/api/state", "Accept-Language: pt-BR\r\n"));
            check(portugueseError.contains("O PC tentou redirecionar") && portugueseError.contains("proxy_redirect"), "native errors follow explicit Portuguese preference");
            check("pt-BR".equals(remote.language.get()), "language preference reaches the server unchanged");
            remote.redirect.set(false);
            check(raw(proxy, request(proxy, "GET", "/i18n.js", "")).startsWith("HTTP/1.1 200"), "translation module can load through native transport");
            for (String asset : new String[] {"/mobile-shortcuts.js", "/mobile-shortcuts.css", "/mobile-control-layout.js", "/mobile-control-layout.css"})
                check(raw(proxy, request(proxy, "GET", asset, "")).startsWith("HTTP/1.1 200"), "phone module " + asset + " loads through native transport");
            HttpURLConnection live = (HttpURLConnection) new URL(proxy.origin() + "/api/stream?monitor=DP-1").openConnection(); live.setReadTimeout(3000);
            try (InputStream input = live.getInputStream()) {
                check(remote.streamOpened.await(2, TimeUnit.SECONDS), "upstream stream opened");
                check(input.read() == 'f', "first live byte arrives before upstream completes");
                long pauseAt = System.nanoTime();
                proxy.setPaused(true);
                check(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - pauseAt) < 200, "pause must not block UI while upstream waits five seconds");
                // Resume immediately: old requests must remain canceled.
                proxy.setPaused(false);
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1);
                while (proxy.activeRequests() != 0 && System.nanoTime() < deadline) Thread.sleep(5);
                check(proxy.activeRequests() == 0, "pause interrupts upstream TLS read without waiting for next frame");
                boolean ended = false;
                try { while (input.read() != -1) { } ended = true; } catch (IOException canceled) { ended = true; }
                check(ended, "pause cancels active downstream stream");
            }
            live.disconnect(); proxy.setPaused(false);
            check(raw(proxy, request(proxy, "GET", "/api/state", "")).startsWith("HTTP/1.1 200"), "proxy resumes after pause");
        }
        try (Remote remote = new Remote(fixtures.resolve("good.p12")); LoopbackProxy proxy = proxy(remote, fixtures.resolve("good.crt"), "127.0.0.1")) {
            HttpURLConnection live = (HttpURLConnection) new URL(proxy.origin() + "/api/stream").openConnection(); live.setReadTimeout(3000);
            try (InputStream input = live.getInputStream()) {
                check(input.read() == 'f', "destroy test starts an active TLS stream");
                long closeAt = System.nanoTime();
                proxy.close();
                check(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - closeAt) < 200, "Activity destroy must not block on TLS cleanup");
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1);
                while (proxy.activeRequests() != 0 && System.nanoTime() < deadline) Thread.sleep(5);
                check(proxy.activeRequests() == 0, "destroy interrupts upstream TLS reader");
            } finally { live.disconnect(); }
        }
        try (Remote remote = new Remote(fixtures.resolve("good.p12")); LoopbackProxy proxy = proxy(remote, fixtures.resolve("good.crt"), "127.0.0.1")) {
            proxy.setPaused(true);
            try (Socket incomplete = new Socket("127.0.0.1", URI.create(proxy.origin()).getPort())) {
                incomplete.setSoTimeout(1000);
                incomplete.getOutputStream().write("GET /api/state HTTP/1.1\r\n".getBytes(StandardCharsets.US_ASCII));
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1);
                while (proxy.activeRequests() == 0 && System.nanoTime() < deadline) Thread.sleep(5);
                check(proxy.activeRequests() == 1, "incomplete request is tracked while paused");
                proxy.close();
                boolean ended = false;
                try { ended = incomplete.getInputStream().read() == -1; } catch (SocketException canceled) { ended = true; }
                check(ended, "destroy closes a request that arrived while already paused");
                check(remote.hits.get() == 0, "paused incomplete request never reaches PC");
            }
        }
        try (Remote remote = new Remote(fixtures.resolve("good.p12")); LoopbackProxy proxy = proxy(remote, fixtures.resolve("good.crt"), "localhost")) {
            check(raw(proxy, request(proxy, "GET", "/api/state", "Authorization: Bearer must-not-reach\r\n")).startsWith("HTTP/1.1 502"), "hostname mismatch rejected");
            check(remote.hits.get() == 0, "no HTTP headers sent after hostname failure");
        }
        try (Remote remote = new Remote(fixtures.resolve("child.p12")); LoopbackProxy proxy = proxy(remote, fixtures.resolve("child.crt"), "127.0.0.1")) {
            check(raw(proxy, request(proxy, "GET", "/api/state", "Authorization: Bearer test-only\r\n")).startsWith("HTTP/1.1 200"), "CA-issued leaf is accepted when that exact leaf is pinned");
            check("Bearer test-only".equals(remote.auth.get()), "matching CA-issued leaf can receive Authorization");
        }
        try (Remote remote = new Remote(fixtures.resolve("child.p12")); LoopbackProxy proxy = proxy(remote, fixtures.resolve("good.crt"), "127.0.0.1")) {
            check(raw(proxy, request(proxy, "GET", "/api/state", "Authorization: Bearer test-only\r\n")).startsWith("HTTP/1.1 200"), "a renewed leaf issued by the pinned CA is accepted without a new app");
            check("Bearer test-only".equals(remote.auth.get()), "CA-issued leaf can receive Authorization");
        }
        try (Remote remote = new Remote(fixtures.resolve("wrong.p12")); LoopbackProxy proxy = proxy(remote, fixtures.resolve("good.crt"), "127.0.0.1")) {
            String response = raw(proxy, request(proxy, "GET", "/api/state", "Authorization: Bearer must-not-reach\r\n"));
            check(response.startsWith("HTTP/1.1 502 proxy_certificate"), "a certificate outside the pinned CA is rejected as a certificate error, not as unreachable: " + response.split("\r\n")[0]);
            check(response.contains("\"errorCode\":\"proxy_certificate\""), "certificate mismatch body names the code");
            check(remote.hits.get() == 0, "pin rejects before sending Authorization");
        }
        try (Remote remote = new Remote(fixtures.resolve("good.p12")); LoopbackProxy proxy = proxy(remote, fixtures.resolve("child.crt"), "127.0.0.1")) {
            check(raw(proxy, request(proxy, "GET", "/api/state", "Authorization: Bearer must-not-reach\r\n")).startsWith("HTTP/1.1 502 proxy_certificate"), "the issuing CA is not accepted when only its leaf is pinned");
            check(remote.hits.get() == 0, "pin rejects the parent CA before sending Authorization");
        }
        try (ServerSocket occupied = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")); InputStream certificate = Files.newInputStream(fixtures.resolve("good.crt"))) {
            boolean rejected = false;
            try { new LoopbackProxy(URI.create("https://127.0.0.1:443"), certificate, occupied.getLocalPort()); }
            catch (BindException expected) { rejected = true; }
            check(rejected, "occupied local port must fail without fallback");
        }
        rdTunnel(fixtures);
        System.out.println("Native proxy: " + checks + " checks passed.");
    }
}
