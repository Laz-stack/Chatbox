package io.github.lazstack.chatbox;

import android.net.Uri;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * The app's window (Chatbox in Chrome). Only change from the library's launcher: cards that the
 * card browser and "Open with" hand over come from this app's own file provider, and the
 * library drops those from a share unless the app says it trusts them. Chatbox links opened
 * from other apps are trusted here too: the library only recognises its own class name for that.
 */
public class ChatboxLauncherActivity extends LauncherActivity {
    static final String CARDS = "io.github.lazstack.chatbox.cards";

    @Override
    protected boolean isTrustedContentUri(Uri uri) {
        if (uri != null && "content".equals(uri.getScheme()) && CARDS.equals(uri.getAuthority())) return true;
        return super.isTrustedContentUri(uri);
    }

    @Override
    protected boolean isTrustedIntentUrl(Uri uri) {
        if (uri != null && "https".equals(uri.getScheme()) && "laz-stack.github.io".equalsIgnoreCase(uri.getHost())
                && uri.getPath() != null && uri.getPath().startsWith("/Chatbox")) return true;
        return super.isTrustedIntentUrl(uri);
    }
}
