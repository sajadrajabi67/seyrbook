package __PACKAGE__;

import android.Manifest;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.k2fsa.sherpa.onnx.FeatureConfig;
import com.k2fsa.sherpa.onnx.OfflineModelConfig;
import com.k2fsa.sherpa.onnx.OfflineNemoEncDecCtcModelConfig;
import com.k2fsa.sherpa.onnx.OfflineRecognizer;
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig;
import com.k2fsa.sherpa.onnx.OfflineStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "AndroidSpeech", permissions = {
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
})
public class AndroidSpeechPlugin extends Plugin {
    private static final int SAMPLE_RATE = 16000;
    private static final int MAX_AUDIO_BYTES = SAMPLE_RATE * 2 * 180;
    private static final String MODEL_URL =
        "https://huggingface.co/Reza2kn/Shenava-Rizeh-Pizeh-v1.0-sherpa-onnx/resolve/main/model.onnx?download=true";
    private static final String TOKENS_URL =
        "https://huggingface.co/Reza2kn/Shenava-Rizeh-Pizeh-v1.0-sherpa-onnx/resolve/main/tokens.txt?download=true";

    private final Object audioLock = new Object();
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ByteArrayOutputStream audioBytes = new ByteArrayOutputStream();
    private volatile boolean recording = false;
    private AudioRecord audioRecord;
    private Thread audioThread;
    private OfflineRecognizer recognizer;

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
            return;
        }
        startAfterPermission(call);
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            startAfterPermission(call);
        } else {
            call.reject("اجازه دسترسی به میکروفون داده نشد.");
        }
    }

    private void startAfterPermission(PluginCall call) {
        worker.execute(() -> {
            try {
                synchronized (audioLock) {
                    if (recording) {
                        JSObject result = new JSObject();
                        result.put("listening", true);
                        call.resolve(result);
                        return;
                    }
                }
                ensureModelAndRecognizer();
                beginRecording();
                JSObject result = new JSObject();
                result.put("listening", true);
                result.put("offline", true);
                call.resolve(result);
            } catch (Exception error) {
                stopRecorderQuietly();
                call.reject("آماده‌سازی تشخیص گفتار آفلاین ناموفق بود: " + error.getMessage(), error);
            }
        });
    }

    private synchronized void ensureModelAndRecognizer() throws Exception {
        File modelDir = new File(getContext().getFilesDir(), "sherpa-persian-rizeh");
        if (!modelDir.exists() && !modelDir.mkdirs()) {
            throw new Exception("فضای ذخیره‌سازی برنامه آماده نشد.");
        }
        File modelFile = new File(modelDir, "model.onnx");
        File tokensFile = new File(modelDir, "tokens.txt");
        if (modelFile.length() < 1024) downloadFile(MODEL_URL, modelFile);
        if (tokensFile.length() < 100) downloadFile(TOKENS_URL, tokensFile);

        if (recognizer == null) {
            OfflineNemoEncDecCtcModelConfig nemo = new OfflineNemoEncDecCtcModelConfig();
            nemo.setModel(modelFile.getAbsolutePath());

            OfflineModelConfig model = new OfflineModelConfig();
            model.setNemo(nemo);
            model.setTokens(tokensFile.getAbsolutePath());
            model.setModelType("nemo_ctc");
            model.setNumThreads(Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors())));

            FeatureConfig feature = new FeatureConfig();
            feature.setSampleRate(SAMPLE_RATE);
            feature.setFeatureDim(80);

            OfflineRecognizerConfig config = new OfflineRecognizerConfig();
            config.setFeatConfig(feature);
            config.setModelConfig(model);
            config.setDecodingMethod("greedy_search");
            recognizer = new OfflineRecognizer(null, config);
        }
    }

    private void downloadFile(String address, File destination) throws Exception {
        File temporary = new File(destination.getParentFile(), destination.getName() + ".download");
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(address).openConnection();
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(60000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "Seyrbook-Offline-ASR/1.0");
            connection.connect();
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                throw new Exception("دریافت مدل از مخزن ناموفق بود (HTTP " + status + ").");
            }
            try (InputStream input = connection.getInputStream();
                 FileOutputStream output = new FileOutputStream(temporary)) {
                byte[] buffer = new byte[64 * 1024];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                output.getFD().sync();
            }
            if (temporary.length() < 100) throw new Exception("فایل مدل ناقص دریافت شد.");
            if (destination.exists() && !destination.delete()) {
                throw new Exception("فایل مدل قبلی جایگزین نشد.");
            }
            if (!temporary.renameTo(destination)) throw new Exception("ذخیره فایل مدل کامل نشد.");
        } finally {
            if (connection != null) connection.disconnect();
            if (temporary.exists()) temporary.delete();
        }
    }

    private void beginRecording() throws Exception {
        int minBuffer = AudioRecord.getMinBufferSize(
            SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT
        );
        if (minBuffer <= 0) throw new Exception("میکروفون با قالب صوتی موردنیاز آماده نشد.");
        int bufferSize = Math.max(minBuffer * 2, 8192);
        AudioRecord recorder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            recorder = new AudioRecord.Builder()
                .setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
                .setAudioFormat(new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(SAMPLE_RATE)
                    .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                    .build())
                .setBufferSizeInBytes(bufferSize)
                .build();
        } else {
            recorder = new AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION, SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufferSize
            );
        }
        if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
            recorder.release();
            throw new Exception("شروع ضبط صدا ممکن نشد.");
        }
        synchronized (audioLock) {
            audioBytes.reset();
            audioRecord = recorder;
            recording = true;
        }
        recorder.startRecording();
        audioThread = new Thread(() -> {
            byte[] buffer = new byte[4096];
            while (recording) {
                int count = recorder.read(buffer, 0, buffer.length);
                if (count > 0) {
                    synchronized (audioLock) {
                        if (audioBytes.size() + count > MAX_AUDIO_BYTES) {
                            recording = false;
                            break;
                        }
                        audioBytes.write(buffer, 0, count);
                    }
                } else if (count < 0) {
                    recording = false;
                    break;
                }
            }
        }, "SeyrbookOfflineAudioCapture");
        audioThread.start();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        worker.execute(() -> {
            try {
                byte[] pcm;
                AudioRecord recorder;
                Thread reader;
                synchronized (audioLock) {
                    recording = false;
                    recorder = audioRecord;
                    reader = audioThread;
                }
                if (recorder != null) {
                    try { recorder.stop(); } catch (Exception ignored) { }
                }
                if (reader != null && reader != Thread.currentThread()) reader.join(2500);
                synchronized (audioLock) {
                    pcm = audioBytes.toByteArray();
                    audioBytes.reset();
                    audioRecord = null;
                    audioThread = null;
                }
                if (recorder != null) recorder.release();

                if (pcm.length < SAMPLE_RATE / 4) {
                    JSObject result = new JSObject();
                    result.put("stopped", true);
                    result.put("text", "");
                    call.resolve(result);
                    return;
                }

                float[] samples = new float[pcm.length / 2];
                for (int i = 0, j = 0; i + 1 < pcm.length; i += 2, j++) {
                    short value = (short) ((pcm[i] & 0xff) | (pcm[i + 1] << 8));
                    samples[j] = value / 32768.0f;
                }

                ensureModelAndRecognizer();
                OfflineStream stream = recognizer.createStream();
                String text;
                try {
                    stream.acceptWaveform(samples, SAMPLE_RATE);
                    recognizer.decode(stream);
                    text = recognizer.getResult(stream).getText();
                } finally {
                    stream.release();
                }
                JSObject result = new JSObject();
                result.put("stopped", true);
                result.put("text", text == null ? "" : text.trim());
                result.put("offline", true);
                call.resolve(result);
            } catch (Exception error) {
                stopRecorderQuietly();
                call.reject("تبدیل صدای ضبط‌شده به متن ناموفق بود: " + error.getMessage(), error);
            }
        });
    }

    private void stopRecorderQuietly() {
        recording = false;
        AudioRecord recorder = audioRecord;
        audioRecord = null;
        if (recorder != null) {
            try { recorder.stop(); } catch (Exception ignored) { }
            try { recorder.release(); } catch (Exception ignored) { }
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopRecorderQuietly();
        worker.shutdownNow();
        if (recognizer != null) {
            try { recognizer.release(); } catch (Exception ignored) { }
            recognizer = null;
        }
        super.handleOnDestroy();
    }
}
