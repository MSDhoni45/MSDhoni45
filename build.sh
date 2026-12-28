set -ex
xcodebuild -version
curl -fsSL -o ort.tar.bz2 https://github.com/csukuangfj/onnxruntime-libs/releases/download/v1.17.1/onnxruntime.xcframework-1.17.1.tar.bz2
echo "8406c942426551f826a73cb968afbe6dbe04cef899e2fe9c17a7ed775cba69f7  ort.tar.bz2" | shasum -a 256 -c
tar xjf ort.tar.bz2
rm -rf out; mkdir -p out
for K in iphonesimulator iphoneos; do
  if [ $K = iphoneos ]; then T=arm64-apple-ios16.0; F=onnxruntime.xcframework/ios-arm64; else T=arm64-apple-ios16.0-simulator; F=onnxruntime.xcframework/ios-arm64_x86_64-simulator; fi
  A=out/$K/Payload/Jarvis.app; mkdir -p $A
  cp Info.plist heard.wav $A/; cp -r web models $A/
  P=iPhoneOS; [ $K = iphoneos ] || P=iPhoneSimulator
  SV=$(xcrun --sdk $K --show-sdk-version)
  plutil -insert CFBundleSupportedPlatforms -json "[\"$P\"]" $A/Info.plist
  plutil -insert DTPlatformName -string $K $A/Info.plist; plutil -insert DTPlatformVersion -string $SV $A/Info.plist; plutil -insert DTSDKName -string $K$SV $A/Info.plist
  sips -z 120 120 web/icons/maskable-512.png --out $A/Icon60@2x.png >/dev/null; sips -z 180 180 web/icons/maskable-512.png --out $A/Icon60@3x.png >/dev/null
  S=$(xcrun --sdk $K --show-sdk-path)
  xcrun --sdk $K clang -c -O2 -target $T -isysroot $S -Ionnxruntime.xcframework/Headers spot.c -o spot.o
  xcrun --sdk $K swiftc -O -swift-version 5 -sdk $S -target $T -module-name Jarvis -import-objc-header spot.h main.swift look.swift spot.o $F/libonnxruntime.a -framework CoreML -lc++ -o $A/Jarvis
  plutil -convert binary1 $A/Info.plist; plutil -lint $A/Info.plist
done
cp hey.wav jarvis.wav out/iphonesimulator/Payload/Jarvis.app/
codesign --force -s - out/iphonesimulator/Payload/Jarvis.app
codesign --force -s - out/iphoneos/Payload/Jarvis.app
otool -L out/iphoneos/Payload/Jarvis.app/Jarvis | grep swift
file out/iphoneos/Payload/Jarvis.app/Jarvis
(cd out/iphoneos && zip -qr ../Jarvis-iPhone.ipa Payload)
