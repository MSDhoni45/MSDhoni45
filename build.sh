set -ex
V=1.20.1
curl -fsSL https://github.com/microsoft/onnxruntime/releases/download/v$V/onnxruntime-osx-arm64-$V.tgz | tar xz
O=onnxruntime-osx-arm64-$V
A=out/Jarvis.app/Contents
rm -rf out; mkdir -p $A/MacOS $A/Resources $A/Frameworks Jarvis.iconset
cp Info.plist $A/; cp -r web models $A/Resources/
for s in 16 32 128 256 512; do sips -z $s $s web/icons/icon-512.png --out Jarvis.iconset/icon_${s}x$s.png >/dev/null; done
sips -z 32 32 web/icons/icon-512.png --out Jarvis.iconset/icon_16x16@2x.png >/dev/null
sips -z 512 512 web/icons/icon-512.png --out Jarvis.iconset/icon_256x256@2x.png >/dev/null
iconutil -c icns Jarvis.iconset -o $A/Resources/Jarvis.icns
cp -L $O/lib/libonnxruntime.$V.dylib $A/Frameworks/
clang -c -O2 -target arm64-apple-macos13 -I$O/include spot.c -o spot.o
swiftc -O -swift-version 5 -target arm64-apple-macos13 -import-objc-header spot.h main.swift look.swift spot.o $A/Frameworks/libonnxruntime.$V.dylib -Xlinker -rpath -Xlinker @executable_path/../Frameworks -o $A/MacOS/Jarvis
codesign --force --deep -s - out/Jarvis.app
codesign -dv out/Jarvis.app
(cd out && ditto -c -k --keepParent Jarvis.app Jarvis-Mac.zip)
