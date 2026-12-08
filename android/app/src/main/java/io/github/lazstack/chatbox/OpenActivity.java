package io.github.lazstack.chatbox;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.widget.Toast;

import java.io.File;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * "Open with › Chatbox" and "Share › Import to Chatbox" for card files: copies them in, then
 * hands them to Chatbox's import review like a download from the card browser.
 */
public class OpenActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        List<Uri> uris = uris(getIntent());
        if (uris.isEmpty()) {
            Toast.makeText(this, "Nothing to import.", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        new Thread(() -> {
            List<File> files = new ArrayList<>();
            int skipped = 0;
            for (Uri u : uris) {
                try (InputStream in = getContentResolver().openInputStream(u)) {
                    if (in == null) { skipped++; continue; }
                    File f = CardHandoff.save(this, CardHandoff.readAll(in, CardHandoff.MAX_BYTES), name(u));
                    if (f == null) skipped++;
                    else files.add(f);
                } catch (Exception e) {
                    skipped++;
                }
            }
            if (files.isEmpty()) {
                runOnUiThread(() -> {
                    Toast.makeText(this, "That isn't a character card (PNG, JSON, ZIP or CHARX).", Toast.LENGTH_LONG).show();
                    finish();
                });
                return;
            }
            final int left = skipped;
            CardHandoff.deliver(this, files, message -> {
                if (message != null) Toast.makeText(this, message, Toast.LENGTH_LONG).show();
                else if (left > 0) Toast.makeText(this, left + " file(s) weren't cards and were left out.", Toast.LENGTH_LONG).show();
                finish();
            });
        }).start();
    }

    @SuppressWarnings("deprecation")
    private static List<Uri> uris(Intent i) {
        List<Uri> out = new ArrayList<>();
        if (i == null) return out;
        String a = i.getAction();
        if (Intent.ACTION_VIEW.equals(a) && i.getData() != null) out.add(i.getData());
        else if (Intent.ACTION_SEND.equals(a)) {
            Uri u = Build.VERSION.SDK_INT >= 33 ? i.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class) : i.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) out.add(u);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(a)) {
            ArrayList<Uri> list = Build.VERSION.SDK_INT >= 33 ? i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class) : i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) out.addAll(list);
        }
        if (out.isEmpty() && i.getClipData() != null)
            for (int k = 0; k < i.getClipData().getItemCount(); k++) {
                Uri u = i.getClipData().getItemAt(k).getUri();
                if (u != null) out.add(u);
            }
        return out;
    }

    private String name(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null && !n.isEmpty()) return n;
            }
        } catch (Exception ignored) {}
        String last = u.getLastPathSegment();
        return last == null ? "card" : last;
    }
}
