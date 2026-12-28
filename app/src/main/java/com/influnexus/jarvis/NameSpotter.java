package com.influnexus.jarvis;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.FloatBuffer;
import java.util.ArrayDeque;
import java.util.Collections;

/** Says how much the last two seconds sound like "Hey Jarvis", with the models of openWakeWord. The same as js/wake.js. */
final class NameSpotter implements AutoCloseable {
    static final int PIECE = 1280;
    private static final int BEFORE = 480, TONES = 32, WINDOW = 76, NUMBERS = 96, STEPS = 16;
    private final OrtEnvironment env = OrtEnvironment.getEnvironment();
    private final OrtSession picture, meaning, name, alone;
    /** How sure the last push was of "Jarvis" without "Hey". */
    float shorter;
    private float lastShort;
    private final float[] before = new float[BEFORE];
    private final ArrayDeque<float[]> frames = new ArrayDeque<>(), meanings = new ArrayDeque<>();

    NameSpotter(Context context) throws Exception {
        OrtSession.SessionOptions options = new OrtSession.SessionOptions();
        options.setIntraOpNumThreads(1);
        options.setInterOpNumThreads(1);
        picture = env.createSession(read(context, "melspectrogram"), options);
        meaning = env.createSession(read(context, "embedding_model"), options);
        name = env.createSession(read(context, "hey_jarvis_v0.1"), options);
        alone = env.createSession(read(context, "jarvis"), options);
    }

    private static byte[] read(Context context, String file) throws Exception {
        try (InputStream in = context.getAssets().open("models/" + file + ".onnx")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[1 << 16];
            for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
            return out.toByteArray();
        }
    }

    void reset() {
        java.util.Arrays.fill(before, 0);
        frames.clear();
        lastShort = 0;
        meanings.clear();
    }

    float push(short[] piece) throws Exception {
        shorter = 0;
        float[] sound = new float[BEFORE + PIECE];
        System.arraycopy(before, 0, sound, 0, BEFORE);
        for (int n = 0; n < PIECE; n++) sound[BEFORE + n] = piece[n];
        System.arraycopy(sound, PIECE, before, 0, BEFORE);
        float[] drawn = run(picture, sound, 1, sound.length);
        for (int from = 0; from + TONES <= drawn.length; from += TONES) {
            float[] frame = new float[TONES];
            for (int n = 0; n < TONES; n++) frame[n] = drawn[from + n] / 10 + 2;
            frames.add(frame);
        }
        while (frames.size() > WINDOW) frames.poll();
        if (frames.size() < WINDOW) return 0;
        meanings.add(run(meaning, joined(frames, TONES), 1, WINDOW, TONES, 1));
        while (meanings.size() > STEPS) meanings.poll();
        if (meanings.size() < STEPS) return 0;
        // A short word has to sound right twice in a row.
        float now = run(alone, joined(meanings, NUMBERS), 1, STEPS, NUMBERS)[0];
        shorter = Math.min(now, lastShort);
        lastShort = now;
        return run(name, joined(meanings, NUMBERS), 1, STEPS, NUMBERS)[0];
    }

    private static float[] joined(ArrayDeque<float[]> rows, int width) {
        float[] all = new float[rows.size() * width];
        int at = 0;
        for (float[] row : rows) { System.arraycopy(row, 0, all, at, width); at += width; }
        return all;
    }

    private float[] run(OrtSession model, float[] values, long... shape) throws Exception {
        try (OnnxTensor in = OnnxTensor.createTensor(env, FloatBuffer.wrap(values), shape);
             OrtSession.Result out = model.run(Collections.singletonMap(model.getInputNames().iterator().next(), in))) {
            FloatBuffer found = ((OnnxTensor) out.get(0)).getFloatBuffer();
            float[] answer = new float[found.remaining()];
            found.get(answer);
            return answer;
        }
    }

    @Override public void close() throws Exception { picture.close(); meaning.close(); name.close(); alone.close(); }
}
