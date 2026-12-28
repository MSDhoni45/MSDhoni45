#include "spot.h"
#include "onnxruntime_c_api.h"
#include <stdio.h>
#include <string.h>
enum { PIECE = 1280, BEFORE = 480, TONES = 32, WINDOW = 76, NUMBERS = 96, STEPS = 16 };
static const OrtApi *ort;
static OrtEnv *env;
static OrtSession *model[4];
static char *in_name[4], *out_name[4], trouble[400];
static OrtMemoryInfo *memory;
static float before[BEFORE], frames[WINDOW][TONES], meanings[STEPS][NUMBERS];
static int frame_count, meaning_count;
static float shorter, last_short;
float spot_short(void) { return shorter; }

static int bad(OrtStatus *status) {
    if (!status) return 0;
    snprintf(trouble, sizeof trouble, "%s", ort->GetErrorMessage(status));
    ort->ReleaseStatus(status);
    return 1;
}
const char *spot_trouble(void) { return trouble; }
int spot_open(const char *folder) {
    static const char *files[4] = {"melspectrogram", "embedding_model", "hey_jarvis_v0.1", "jarvis"};
    ort = OrtGetApiBase()->GetApi(ORT_API_VERSION);
    if (!ort) return 0;
    OrtSessionOptions *options;
    OrtAllocator *allocator;
    if (bad(ort->CreateEnv(ORT_LOGGING_LEVEL_ERROR, "jarvis", &env)) || bad(ort->CreateSessionOptions(&options))) return 0;
    if (bad(ort->SetIntraOpNumThreads(options, 1)) || bad(ort->SetInterOpNumThreads(options, 1))) return 0;
    if (bad(ort->GetAllocatorWithDefaultOptions(&allocator)) || bad(ort->CreateCpuMemoryInfo(OrtArenaAllocator, OrtMemTypeDefault, &memory))) return 0;
    for (int n = 0; n < 4; n++) {
        char path[2000];
        snprintf(path, sizeof path, "%s/%s.onnx", folder, files[n]);
        if (bad(ort->CreateSession(env, path, options, &model[n]))) return 0;
        if (bad(ort->SessionGetInputName(model[n], 0, allocator, &in_name[n])) || bad(ort->SessionGetOutputName(model[n], 0, allocator, &out_name[n]))) return 0;
    }
    ort->ReleaseSessionOptions(options);
    return 1;
}
void spot_reset(void) { memset(before, 0, sizeof before); frame_count = meaning_count = 0; last_short = 0; }

static int run(int n, float *values, size_t count, const int64_t *shape, size_t rank, float *answer, size_t most) {
    OrtValue *in = NULL, *out = NULL;
    OrtTensorTypeAndShapeInfo *info;
    float *found;
    size_t size = 0;
    if (bad(ort->CreateTensorWithDataAsOrtValue(memory, values, count * sizeof(float), shape, rank, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT, &in))) return 0;
    const char *ins[] = {in_name[n]}, *outs[] = {out_name[n]};
    const OrtValue *given[] = {in};
    if (!bad(ort->Run(model[n], NULL, ins, given, 1, outs, 1, &out)) && !bad(ort->GetTensorMutableData(out, (void **)&found))
        && !bad(ort->GetTensorTypeAndShape(out, &info))) {
        if (bad(ort->GetTensorShapeElementCount(info, &size))) size = 0;
        ort->ReleaseTensorTypeAndShapeInfo(info);
        if (size > most) size = most;
        memcpy(answer, found, size * sizeof(float));
    }
    if (out) ort->ReleaseValue(out);
    ort->ReleaseValue(in);
    return (int)size;
}

float spot_push(const short *piece) {
    float sound[BEFORE + PIECE], drawn[16 * TONES], score = 0;
    shorter = 0;
    memcpy(sound, before, sizeof before);
    for (int n = 0; n < PIECE; n++) sound[BEFORE + n] = piece[n];
    memcpy(before, sound + PIECE, sizeof before);
    int count = run(0, sound, BEFORE + PIECE, (int64_t[]){1, BEFORE + PIECE}, 2, drawn, 16 * TONES) / TONES;
    for (int row = 0; row < count; row++) {
        if (frame_count == WINDOW) { memmove(frames, frames[1], sizeof frames - sizeof frames[0]); frame_count--; }
        for (int n = 0; n < TONES; n++) frames[frame_count][n] = drawn[row * TONES + n] / 10 + 2;
        frame_count++;
    }
    if (frame_count < WINDOW) return 0;
    if (meaning_count == STEPS) { memmove(meanings, meanings[1], sizeof meanings - sizeof meanings[0]); meaning_count--; }
    if (run(1, &frames[0][0], WINDOW * TONES, (int64_t[]){1, WINDOW, TONES, 1}, 4, meanings[meaning_count], NUMBERS) != NUMBERS) return 0;
    if (++meaning_count < STEPS) return 0;
    run(2, &meanings[0][0], STEPS * NUMBERS, (int64_t[]){1, STEPS, NUMBERS}, 3, &score, 1);
    run(3, &meanings[0][0], STEPS * NUMBERS, (int64_t[]){1, STEPS, NUMBERS}, 3, &shorter, 1);
    // A short word has to sound right twice in a row.
    float now = shorter;
    shorter = now < last_short ? now : last_short;
    last_short = now;
    return score;
}
