package app.videopro.editor;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.content.res.AssetManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.webkit.MimeTypeMap;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.FileChannel;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.function.Consumer;

/** The files of the phone: the app's own, the person's photos, videos and sounds, and new ones in the gallery. */
final class Phone implements Content.Places {
    private static final long DAY = 24 * 60 * 60 * 1000L;
    private final AssetManager assets; private final ContentResolver files; private final File own;

    Phone(Context c) { assets = c.getAssets(); files = c.getContentResolver(); own = new File(c.getFilesDir(), "media"); }

    /* ---------- reading. A ref is a content:// address, or "own:" and the name of a copy in the app's storage ---------- */
    @Override public InputStream asset(String name) throws IOException { return assets.open("web/" + name, AssetManager.ACCESS_STREAMING); }
    @Override public FileChannel open(String ref) throws IOException {
        if (ref.startsWith("own:")) { File f = new File(own, ref.substring(4)); if (!own.equals(f.getParentFile())) throw new FileNotFoundException(ref); return new FileInputStream(f).getChannel(); }
        Uri u = Uri.parse(ref); if (!ContentResolver.SCHEME_CONTENT.equals(u.getScheme())) throw new FileNotFoundException(ref);
        ParcelFileDescriptor p = files.openFileDescriptor(u, "r"); if (p == null) throw new FileNotFoundException(ref);
        return new ParcelFileDescriptor.AutoCloseInputStream(p).getChannel();
    }
    @Override public String type(String ref) { String t = ref.startsWith("own:") ? null : files.getType(Uri.parse(ref)); return t == null || t.isEmpty() ? Content.typeOf(ref) : t; }

    /** what the page needs to know about a file somebody chose or sent here. busy hears how far a copy is */
    JSONObject describe(Uri u, Consumer<String> busy) throws IOException, JSONException {
        if (!ContentResolver.SCHEME_CONTENT.equals(u.getScheme())) throw new IOException("This file can’t be opened from here.");
        String name = null, type = files.getType(u); long size = -1;
        try (Cursor c = files.query(u, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) { if (c != null && c.moveToFirst()) { name = c.getString(0); if (!c.isNull(1)) size = c.getLong(1); } } catch (RuntimeException e) { /* some apps don't say */ }
        if (name == null || name.isEmpty()) name = "File"; if (name.lastIndexOf('.') < 1 && type != null) { String x = MimeTypeMap.getSingleton().getExtensionFromMimeType(type); if (x != null) name += "." + x; }
        if (type == null || type.isEmpty() || type.endsWith("*") || type.equals("application/octet-stream")) type = Content.typeOf(name);
        if (type.startsWith("image/")) {
            boolean shown = SHOWN.contains(type.substring(6));
            if (!shown || pixels(u) > MANY) try {
                File f = photo(u, name); String x = f.getName().substring(f.getName().lastIndexOf('.')), ref = "own:" + f.getName();
                return new JSONObject().put("name", name.replaceAll("\\.[A-Za-z0-9]+$", "") + x).put("size", f.length()).put("type", Content.typeOf(x)).put("url", Content.address(ref)).put("path", ref);
            } catch (IOException e) { if (!shown) throw e; }
        }
        // the permission to read it again tomorrow; when a file is only lent, or can't be read in parts, the app keeps a copy
        boolean lasting = false; try { files.takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION); lasting = true; } catch (SecurityException e) { /* lent */ }
        String ref = u.toString(); long real = lasting ? partsOf(u) : -1; if (real > 0) size = real; else { File f = copy(u, name, size, busy); ref = "own:" + f.getName(); size = f.length(); }
        return new JSONObject().put("name", name).put("size", size).put("type", type).put("url", Content.address(ref)).put("path", ref);
    }
    /* the size, if any part of the file can be read directly; otherwise -1 */
    private long partsOf(Uri u) {
        try (ParcelFileDescriptor p = files.openFileDescriptor(u, "r")) { if (p == null) return -1; long n = p.getStatSize(); if (n <= 0) return -1; Os.lseek(p.getFileDescriptor(), 0, OsConstants.SEEK_SET); return n; } catch (IOException | ErrnoException | RuntimeException e) { return -1; }
    }
    private File fresh(String name) throws IOException { if (!own.isDirectory() && !own.mkdirs()) throw new IOException("There is no room left on this phone."); return new File(own, Long.toString(System.nanoTime(), 36) + "-" + name.replaceAll("[^A-Za-z0-9._-]", "_")); }
    /* Photos the web engine can't show, such as HEIC, become a JPG in the app's storage. So do photos with very many pixels,
       because the web engine reads them whole before it makes them smaller, and a phone may not have the memory for that. */
    private static final List<String> SHOWN = Arrays.asList("jpeg", "jpg", "png", "gif", "webp", "avif", "bmp", "x-ms-bmp", "svg+xml"); private static final long MANY = 24_000_000;
    private long pixels(Uri u) { BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; try (InputStream in = files.openInputStream(u)) { BitmapFactory.decodeStream(in, null, o); } catch (IOException | RuntimeException e) { return 0; } return (long) Math.max(0, o.outWidth) * Math.max(0, o.outHeight); }
    private File photo(Uri u, String name) throws IOException {
        Bitmap b; try { b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(files, u), (d, info, s) -> { int w = info.getSize().getWidth(), h = info.getSize().getHeight(), m = Math.max(w, h); d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE); if (m > 4096) d.setTargetSize(Math.max(1, Math.round(w * 4096f / m)), Math.max(1, Math.round(h * 4096f / m))); }); } catch (IOException | RuntimeException e) { throw new IOException(name + " is a kind of photo this phone can’t open."); }
        boolean clear = b.hasAlpha(); File f = fresh(name + (clear ? ".png" : ".jpg")); try (FileOutputStream out = new FileOutputStream(f)) { if (!b.compress(clear ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, 95, out)) throw new IOException(name + " could not be converted."); } catch (IOException e) { f.delete(); throw e; } finally { b.recycle(); } return f;
    }
    private File copy(Uri u, String name, long size, Consumer<String> busy) throws IOException {
        File f = fresh(name); if (size > own.getUsableSpace() - (200L << 20)) throw new IOException(name + " doesn’t fit on this phone any more.");
        try (InputStream in = files.openInputStream(u); FileOutputStream out = new FileOutputStream(f)) {
            if (in == null) throw new FileNotFoundException(name + " could not be opened."); byte[] b = new byte[1 << 20]; long done = 0, told = 0;
            for (int n; (n = in.read(b)) > 0; ) { out.write(b, 0, n); done += n; long now = System.currentTimeMillis(); if (now - told > 400) { told = now; busy.accept("Copying " + name + (size > 0 ? ": " + Math.min(99, done * 100 / size) + "%" : "")); } }
        } catch (IOException e) { f.delete(); throw new IOException(String.valueOf(e.getMessage()).contains("ENOSPC") ? "There is no room left on this phone." : name + " could not be copied."); }
        return f;
    }
    /** a place in the app's storage for a sound that is about to be made, and what the page needs to know about it afterwards */
    File room(String name) throws IOException { return fresh(name); }
    JSONObject own(File f, String name) throws JSONException { String ref = "own:" + f.getName(); return new JSONObject().put("name", name).put("size", f.length()).put("type", Content.typeOf(name)).put("url", Content.address(ref)).put("path", ref); }
    /** lets go of files that no project uses any more. The person's own photos and videos are never touched */
    void keep(Set<String> used) {
        long now = System.currentTimeMillis();
        for (UriPermission p : files.getPersistedUriPermissions()) if (!used.contains(p.getUri().toString()) && now - p.getPersistedTime() > DAY) try { files.releasePersistableUriPermission(p.getUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (SecurityException e) { /* gone already */ }
        File[] l = own.listFiles(); if (l != null) for (File f : l) if (!used.contains("own:" + f.getName()) && now - f.lastModified() > DAY) f.delete();
    }

    /* ---------- new files, in the gallery ---------- */
    static final class Fresh { Uri uri; String name, folder; FileChannel out; }
    Fresh create(String name, String mime) throws IOException {
        Fresh r = new Fresh(); Uri shelf; String dir;
        if (mime.startsWith("video/")) { shelf = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY); dir = Environment.DIRECTORY_MOVIES; }
        else if (mime.startsWith("image/")) { shelf = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY); dir = Environment.DIRECTORY_PICTURES; }
        else if (mime.startsWith("audio/")) { shelf = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY); dir = Environment.DIRECTORY_MUSIC; }
        else { shelf = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY); dir = Environment.DIRECTORY_DOWNLOADS; }
        r.folder = dir + "/VideoPro"; ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, mime); v.put(MediaStore.MediaColumns.RELATIVE_PATH, r.folder); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        try { r.uri = files.insert(shelf, v); } catch (RuntimeException e) { throw new IOException("The phone did not allow a new file: " + e.getMessage()); } if (r.uri == null) throw new IOException("The phone did not allow a new file.");
        ParcelFileDescriptor p; try { p = files.openFileDescriptor(r.uri, "rw"); if (p == null) throw new IOException("The new file could not be opened."); } catch (IOException | RuntimeException e) { delete(r.uri); throw e; } r.out = new ParcelFileDescriptor.AutoCloseOutputStream(p).getChannel();
        r.name = name; try (Cursor c = files.query(r.uri, new String[] { MediaStore.MediaColumns.DISPLAY_NAME }, null, null, null)) { if (c != null && c.moveToFirst() && c.getString(0) != null) r.name = c.getString(0); } catch (RuntimeException e) { /* the name that was asked for, then */ }
        return r;
    }
    /** from now on other apps can see it */
    void show(Uri u) { ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.IS_PENDING, 0); files.update(u, v, null, null); }
    void delete(Uri u) { try { files.delete(u, null, null); } catch (RuntimeException e) { /* gone already */ } }
}
