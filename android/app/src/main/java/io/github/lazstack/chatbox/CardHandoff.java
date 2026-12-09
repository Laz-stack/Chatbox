package io.github.lazstack.chatbox;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import androidx.core.content.FileProvider;


import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Gets a card file from this app into Chatbox's import review.
 *
 * Chatbox is a website, so the file goes through its Share target (manifest share_target,
 * handled by its service worker), by one of three roads, best first:
 *  1. This app's own window (Trusted Web Activity). Chrome only passes shared files to it once
 *     laz-stack.github.io/.well-known/assetlinks.json names this app, so check that first.
 *  2. Chatbox installed from Chrome (Add to Home screen). It is a share target already.
 *  3. Neither: save it to Downloads and say where it is.
 */
final class CardHandoff {
    static final String SITE = "https://laz-stack.github.io";
    static final String APP = SITE + "/Chatbox/";
    static final long MAX_BYTES = 40L * 1024 * 1024;

    private CardHandoff() {}

    /** What the user should be told, or null when Chatbox was opened with the card. */
    interface Done { void run(String message); }

    // ---------------------------------------------------------------- files

    static File dir(Context c) {
        File d = new File(c.getCacheDir(), "cards");
        if (!d.exists()) d.mkdirs();
        // Old hand-overs are no longer needed after a day.
        File[] old = d.listFiles();
        long cut = System.currentTimeMillis() - 24L * 3600 * 1000;
        if (old != null) for (File f : old) if (f.lastModified() < cut) f.delete();
        return d;
    }

    /** Keeps a name safe as a file name, and short. */
    static String safeName(String name) {
        if (name == null || name.trim().isEmpty()) name = "card";
        name = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        if (name.length() > 80) {
            int dot = name.lastIndexOf('.');
            String ext = dot > 0 && name.length() - dot <= 6 ? name.substring(dot) : "";
            name = name.substring(0, 80 - ext.length()) + ext;
        }
        return name;
    }

    /**
     * Writes bytes to a new file in the hand-over folder, fixing the extension from what the
     * bytes are. Returns null when it isn't a card file (PNG, JSON, ZIP or CHARX).
     */
    static File save(Context c, byte[] data, String name) throws IOException {
        String kind = sniff(data);
        if (kind == null) return null;
        name = safeName(name);
        String lower = name.toLowerCase(Locale.ROOT);
        boolean ok = kind.equals("png") ? lower.endsWith(".png")
                // CHARX is a ZIP; as .zip, Android and Chrome both know its type.
                : kind.equals("zip") ? lower.endsWith(".zip")
                : lower.endsWith(".json");
        if (!ok) {
            int dot = name.lastIndexOf('.');
            if (dot > 0 && name.length() - dot <= 6) name = name.substring(0, dot);
            name = name + "." + kind;
        }
        File d = new File(dir(c), Long.toString(System.nanoTime(), 36));
        d.mkdirs();
        File f = new File(d, name);
        try (OutputStream out = new FileOutputStream(f)) { out.write(data); }
        return f;
    }

    /** png, zip or json by the first bytes; null for anything else. */
    static String sniff(byte[] b) {
        if (b == null || b.length < 2) return null;
        if (b.length > 8 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "png";
        if (b[0] == 'P' && b[1] == 'K') return "zip";
        int i = 0;
        if (b.length > 3 && (b[0] & 0xff) == 0xEF && (b[1] & 0xff) == 0xBB && (b[2] & 0xff) == 0xBF) i = 3;
        while (i < b.length && i < 64 && Character.isWhitespace(b[i])) i++;
        if (i < b.length && (b[i] == '{' || b[i] == '[')) return "json";
        return null;
    }

    static byte[] readAll(InputStream in, long max) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[64 * 1024];
        long total = 0;
        for (int n; (n = in.read(buf)) > 0; ) {
            total += n;
            if (total > max) throw new IOException("too big");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    static String mime(File f) {
        String n = f.getName().toLowerCase(Locale.ROOT);
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".json")) return "application/json";
        if (n.endsWith(".zip")) return "application/zip";
        return "application/octet-stream";
    }

    // ---------------------------------------------------------------- hand-over

    /** Call off the main thread (it may check the website). Runs done on the main thread. */
    static void deliver(Activity a, List<File> files, Done done) {
        if (files.isEmpty()) { a.runOnUiThread(() -> done.run("Nothing to import.")); return; }
        boolean verified = verified(a);
        String webapk = verified ? null : installedWebApp(a);
        a.runOnUiThread(() -> {
            try {
                ArrayList<Uri> uris = new ArrayList<>();
                for (File f : files) uris.add(FileProvider.getUriForFile(a, a.getString(R.string.provider_authority), f));
                if (verified || webapk != null) {
                    Intent i = shareIntent(files, uris);
                    if (verified) i.setClass(a, ChatboxLauncherActivity.class);
                    else {
                        i.setPackage(webapk);
                        grant(a, webapk, uris);
                    }
                    // Chrome reads the files for the website.
                    for (String p : browsers(a)) grant(a, p, uris);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    a.startActivity(i);
                    done.run(null);
                    return;
                }
                done.run(saveToDownloads(a, files));
            } catch (Exception e) {
                done.run("Couldn't open Chatbox: " + e.getMessage());
            }
        });
    }

    private static Intent shareIntent(List<File> files, ArrayList<Uri> uris) {
        Intent i;
        if (uris.size() == 1) {
            i = new Intent(Intent.ACTION_SEND);
            i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            i.setType(mime(files.get(0)));
        } else {
            i = new Intent(Intent.ACTION_SEND_MULTIPLE);
            i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            i.setType("*/*");
        }
        android.content.ClipData clip = android.content.ClipData.newRawUri("card", uris.get(0));
        for (int k = 1; k < uris.size(); k++) clip.addItem(new android.content.ClipData.Item(uris.get(k)));
        i.setClipData(clip);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return i;
    }

    private static void grant(Context c, String pkg, List<Uri> uris) {
        for (Uri u : uris) {
            try { c.grantUriPermission(pkg, u, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception ignored) {}
        }
    }

    /** Browsers that can run Chatbox (Custom Tabs providers), Chrome first. */
    static List<String> browsers(Context c) {
        List<String> out = new ArrayList<>();
        PackageManager pm = c.getPackageManager();
        Intent probe = new Intent(Intent.ACTION_VIEW, Uri.parse(APP)).addCategory(Intent.CATEGORY_BROWSABLE);
        for (ResolveInfo r : pm.queryIntentActivities(probe, PackageManager.MATCH_ALL)) {
            String p = r.activityInfo.packageName;
            if (!p.equals(c.getPackageName()) && !out.contains(p)) out.add(p);
        }
        return out;
    }

    /** The Chatbox web app installed from Chrome (a WebAPK), if there is one. */
    static String installedWebApp(Context c) {
        PackageManager pm = c.getPackageManager();
        Intent probe = new Intent(Intent.ACTION_SEND).setType("image/png");
        for (ResolveInfo r : pm.queryIntentActivities(probe, 0)) {
            String p = r.activityInfo.packageName;
            if (!p.startsWith("org.chromium.webapk")) continue;
            CharSequence label = r.loadLabel(pm);
            CharSequence app = r.activityInfo.applicationInfo.loadLabel(pm);
            if ("Chatbox".contentEquals(label == null ? "" : label) || "Chatbox".contentEquals(app == null ? "" : app)) return p;
        }
        return null;
    }

    /** Last resort: the card goes to Downloads, and Chatbox opens so it can be picked. */
    private static String saveToDownloads(Activity a, List<File> files) {
        if (Build.VERSION.SDK_INT < 29) return "Couldn't hand the card to Chatbox. Install Chatbox from Chrome too (⋮ › Add to Home screen).";
        int saved = 0;
        for (File f : files) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, f.getName());
            v.put(MediaStore.Downloads.MIME_TYPE, mime(f));
            v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri u = a.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (u == null) continue;
            try (OutputStream out = a.getContentResolver().openOutputStream(u); InputStream in = new FileInputStream(f)) {
                if (out == null) continue;
                byte[] buf = new byte[64 * 1024];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                saved++;
            } catch (IOException ignored) {}
        }
        a.startActivity(new Intent(a, ChatboxLauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        return saved > 0
                ? "Saved to Downloads. In Chatbox, open Datacat › Import the card I downloaded."
                : "Couldn't save the card.";
    }

    // ---------------------------------------------------------------- verification

    /**
     * True when the website's assetlinks.json names this app and its signing key, which is when
     * Chrome lets this app's own window take shared files. Remembered for a day once true.
     */
    static boolean verified(Context c) {
        SharedPreferences p = c.getSharedPreferences("handoff", Context.MODE_PRIVATE);
        long at = p.getLong("verifiedAt", 0);
        if (System.currentTimeMillis() - at < 24L * 3600 * 1000) return true;
        boolean ok = false;
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(SITE + "/.well-known/assetlinks.json").openConnection();
            h.setConnectTimeout(4000);
            h.setReadTimeout(4000);
            if (h.getResponseCode() == 200) {
                String body = new String(readAll(h.getInputStream(), 256 * 1024), StandardCharsets.UTF_8).toUpperCase(Locale.ROOT);
                String fp = fingerprint(c);
                ok = body.contains(c.getPackageName().toUpperCase(Locale.ROOT)) && fp != null && body.contains(fp);
            }
        } catch (Exception ignored) {
        } finally {
            if (h != null) h.disconnect();
        }
        p.edit().putLong("verifiedAt", ok ? System.currentTimeMillis() : 0).apply();
        return ok;
    }

    /** SHA-256 of this app's signing certificate, as AB:CD:… */
    @SuppressWarnings("deprecation")
    static String fingerprint(Context c) {
        try {
            PackageManager pm = c.getPackageManager();
            Signature[] sigs;
            if (Build.VERSION.SDK_INT >= 28) {
                PackageInfo info = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                sigs = info.signingInfo.getApkContentsSigners();
            } else {
                sigs = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES).signatures;
            }
            byte[] d = MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray());
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < d.length; i++) {
                if (i > 0) sb.append(':');
                sb.append(String.format(Locale.ROOT, "%02X", d[i] & 0xff));
            }
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }
}
