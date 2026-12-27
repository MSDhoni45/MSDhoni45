set -x
date; free -m | sed -n 2p; pgrep -af qemu-system | cut -c1-80
sleep 45
adb logcat -G 8M; adb logcat -c
(adb logcat > out/full.txt) &
A=com.influnexus.jarvis
timeout 120 adb install -t -g app/build/outputs/apk/debug/app-debug.apk
timeout 120 adb install -t app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
timeout 20 adb shell appops set $A SYSTEM_ALERT_WINDOW allow
timeout 20 adb shell cmd notification allow_listener $A/$A.NoteService
timeout 20 adb shell "cmd notification post -t Maira tag1 'Kahan ho?'"
timeout 20 adb shell "cmd notification post -t Bank tag2 'Your OTP is 483920'"
C="timeout 20 adb shell content insert --uri content://com.android.contacts"
$C/raw_contacts --bind account_type:n: --bind account_name:n:
$C/data --bind raw_contact_id:i:1 --bind mimetype:s:vnd.android.cursor.item/name --bind data1:s:Vivek
$C/data --bind raw_contact_id:i:1 --bind mimetype:s:vnd.android.cursor.item/phone_v2 --bind data1:s:9876543210
date; free -m | sed -n 2p; pgrep -af qemu-system | cut -c1-80
timeout -k 5 300 adb shell am instrument -w -r $A.test/androidx.test.runner.AndroidJUnitRunner > out/test.txt 2>&1
date; free -m | sed -n 2p; pgrep -af qemu-system | cut -c1-80
for n in one two three four; do timeout 20 adb pull /sdcard/$n.png out/ || true; done
grep -E 'JarvisTest|Jarvis  *:|chromium|AndroidRuntime|TestRunner|ANR in|FATAL|DEBUG  *:' out/full.txt | tail -300 > out/log.txt
tail -400 out/full.txt > out/last.txt; rm -f out/full.txt
true
