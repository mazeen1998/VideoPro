package app.videopro.editor;

import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.util.Base64;

import java.io.IOException;
import java.nio.ByteBuffer;

/** Makes AAC sound with the phone's own encoder, for web engines that have none. */
final class Sound {
    private final MediaCodec codec; private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo(); private final int rate, frame; private long done;

    Sound(int rate, int channels, int bitrate) throws IOException {
        this.rate = rate; frame = channels * 2;
        MediaFormat f = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, channels);
        f.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC); f.setInteger(MediaFormat.KEY_BIT_RATE, bitrate); f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 1 << 15);
        codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
        try { codec.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE); codec.start(); } catch (RuntimeException e) { codec.release(); throw new IOException("This phone can’t make AAC sound", e); }
    }

    /** takes 16-bit samples, gives back what is finished: " base64" for each piece, " :base64" for the header */
    String feed(byte[] pcm, boolean end) throws IOException {
        StringBuilder out = new StringBuilder(); int at = 0; boolean last = false; long limit = System.nanoTime() + 20_000_000_000L;
        while (at < pcm.length || (end && !last)) {
            int i = codec.dequeueInputBuffer(5000);
            if (i >= 0) {
                ByteBuffer b = codec.getInputBuffer(i); if (b == null) throw new IOException("The sound encoder stopped"); b.clear(); int n = Math.min(b.remaining(), pcm.length - at); n -= n % frame; b.put(pcm, at, n);
                last = end && at + n >= pcm.length; codec.queueInputBuffer(i, 0, n, done * 1_000_000L / rate, last ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0); at += n; done += n / frame;
            }
            if (drain(out, 0)) return out.toString(); if (System.nanoTime() > limit) throw new IOException("The sound encoder does not answer");
        }
        if (end) while (!drain(out, 5000)) if (System.nanoTime() > limit) throw new IOException("The sound encoder does not answer");
        return out.toString();
    }
    /* true when the very last piece has come */
    private boolean drain(StringBuilder out, long wait) {
        for (;;) {
            int i = codec.dequeueOutputBuffer(info, wait); if (i == MediaCodec.INFO_TRY_AGAIN_LATER) return false;
            if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { ByteBuffer h = codec.getOutputFormat().getByteBuffer("csd-0"); if (h != null) add(out.append(" :"), h.duplicate()); continue; }
            if (i < 0) continue;
            ByteBuffer b = codec.getOutputBuffer(i); if (b != null && info.size > 0 && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) { b.position(info.offset); b.limit(info.offset + info.size); add(out.append(' '), b); }
            codec.releaseOutputBuffer(i, false); if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return true;
        }
    }
    private static void add(StringBuilder out, ByteBuffer b) { byte[] d = new byte[b.remaining()]; b.get(d); out.append(Base64.encodeToString(d, Base64.NO_WRAP)); }
    void close() { try { codec.stop(); } catch (RuntimeException e) { /* it had stopped */ } codec.release(); }
}
