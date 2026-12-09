package io.github.lazstack.chatbox;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.List;
import java.util.Locale;

/**
 * Hands cards to Chatbox without Chrome's file sharing (which arrived empty): the files are
 * served for two minutes on this phone only (127.0.0.1, a random port), behind a one-time code,
 * to Chatbox's own website only. Chatbox opens at #/take?p=PORT&t=CODE&n=COUNT and fetches them.
 */
final class LocalCard {
    private static final String ORIGIN = "https://laz-stack.github.io";
    private static final long LIFE_MS = 120_000;

    private LocalCard() {}

    /** Starts serving; returns the Chatbox address that fetches the files. */
    static String serve(List<File> files) throws Exception {
        ServerSocket server = new ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"));
        server.setSoTimeout(5000);
        byte[] raw = new byte[24];
        new SecureRandom().nextBytes(raw);
        StringBuilder sb = new StringBuilder();
        for (byte b : raw) sb.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        String token = sb.toString();
        long until = System.currentTimeMillis() + LIFE_MS;
        Thread t = new Thread(() -> {
            boolean[] taken = new boolean[files.size()];
            try {
                while (System.currentTimeMillis() < until && !all(taken)) {
                    Socket s;
                    try { s = server.accept(); } catch (java.net.SocketTimeoutException e) { continue; } catch (java.io.IOException e) { break; }
                    try { answer(s, files, token, taken); } catch (Exception ignored) {} finally { try { s.close(); } catch (Exception ignored) {} }
                }
            } finally {
                try { server.close(); } catch (Exception ignored) {}
            }
        }, "chatbox-card");
        t.setDaemon(true);
        t.start();
        return CardHandoff.APP + "?source=twa#/take?p=" + server.getLocalPort() + "&t=" + token + "&n=" + files.size();
    }

    private static boolean all(boolean[] b) {
        for (boolean x : b) if (!x) return false;
        return true;
    }

    private static void answer(Socket s, List<File> files, String token, boolean[] taken) throws Exception {
        s.setSoTimeout(10000);
        BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.ISO_8859_1));
        String first = in.readLine();
        if (first == null) return;
        String origin = null;
        for (String h; (h = in.readLine()) != null && !h.isEmpty(); ) {
            int c = h.indexOf(':');
            if (c > 0 && h.substring(0, c).trim().equalsIgnoreCase("origin")) origin = h.substring(c + 1).trim();
        }
        OutputStream out = s.getOutputStream();
        String[] parts = first.split(" ");
        String method = parts.length > 0 ? parts[0] : "";
        String path = parts.length > 1 ? parts[1] : "";
        boolean ours = ORIGIN.equals(origin);
        String cors = ours
                ? "Access-Control-Allow-Origin: " + ORIGIN + "\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Allow-Methods: GET\r\nAccess-Control-Expose-Headers: X-Name\r\nVary: Origin\r\n"
                : "";
        if (method.equals("OPTIONS")) {
            out.write(("HTTP/1.1 204 No Content\r\n" + cors + "Access-Control-Max-Age: 60\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
            return;
        }
        // GET /card/<i>?t=<token>
        int i = -1;
        if (ours && method.equals("GET") && path.startsWith("/card/") && path.endsWith("?t=" + token)) {
            try { i = Integer.parseInt(path.substring(6, path.indexOf('?'))); } catch (Exception ignored) {}
        }
        if (i < 0 || i >= files.size()) {
            out.write(("HTTP/1.1 404 Not Found\r\n" + cors + "Content-Length: 0\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
            return;
        }
        File f = files.get(i);
        String head = "HTTP/1.1 200 OK\r\n" + cors
                + "Content-Type: " + CardHandoff.mime(f) + "\r\n"
                + "X-Name: " + URLEncoder.encode(f.getName(), "UTF-8") + "\r\n"
                + "Cache-Control: no-store\r\nContent-Length: " + f.length() + "\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.ISO_8859_1));
        try (InputStream fi = new FileInputStream(f)) {
            byte[] buf = new byte[64 * 1024];
            for (int n; (n = fi.read(buf)) > 0; ) out.write(buf, 0, n);
        }
        out.flush();
        taken[i] = true;
    }
}
