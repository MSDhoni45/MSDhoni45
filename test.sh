adb install -g app/build/outputs/apk/debug/app-debug.apk
adb install app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb logcat -c
adb shell am instrument -w com.influnexus.jarvis.test/androidx.test.runner.AndroidJUnitRunner | tee out/test.txt
for n in one two three four; do adb pull /sdcard/$n.png out/ || true; done
adb logcat -d | grep -E 'JarvisTest|Jarvis |chromium|AndroidRuntime|TestRunner' | tail -200 > out/log.txt
true
