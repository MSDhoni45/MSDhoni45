set -ex
xcodebuild -version
V=1.20.0
curl -fsSL -o ort.zip https://download.onnxruntime.ai/pod-archive-onnxruntime-c-$V.zip
unzip -q ort.zip -d ort; find ort -maxdepth 3 | head -30
rm -rf out; mkdir -p out
for K in iphonesimulator iphoneos; do
  if [ $K = iphoneos ]; then T=arm64-apple-ios16.0; F=$(ls -d ort/onnxruntime.xcframework/ios-arm64); else T=arm64-apple-ios16.0-simulator; F=$(ls -d ort/onnxruntime.xcframework/ios-*simulator); fi
  A=out/$K/Payload/Jarvis.app; mkdir -p $A
  cp Info.plist heard.wav $A/; cp -r web models $A/
  P=iPhoneOS; [ $K = iphoneos ] || P=iPhoneSimulator
  SV=$(xcrun --sdk $K --show-sdk-version)
  plutil -insert CFBundleSupportedPlatforms -json "[\"$P\"]" $A/Info.plist
  plutil -insert DTPlatformName -string $K $A/Info.plist; plutil -insert DTPlatformVersion -string $SV $A/Info.plist; plutil -insert DTSDKName -string $K$SV $A/Info.plist
  sips -z 120 120 web/icons/icon-512.png --out $A/Icon60@2x.png >/dev/null; sips -z 180 180 web/icons/icon-512.png --out $A/Icon60@3x.png >/dev/null
  S=$(xcrun --sdk $K --show-sdk-path)
  H=$(dirname $(find ort -name onnxruntime_c_api.h | head -1))
  xcrun --sdk $K clang -c -O2 -target $T -isysroot $S -I$H spot.c -o spot.o
  xcrun --sdk $K swiftc -O -swift-version 5 -sdk $S -target $T -module-name Jarvis -import-objc-header spot.h main.swift spot.o -F $F -framework onnxruntime -framework CoreML -lc++ -o $A/Jarvis
  plutil -convert binary1 $A/Info.plist; plutil -lint $A/Info.plist
done
cp hey.wav out/iphonesimulator/Payload/Jarvis.app/
codesign --force -s - out/iphonesimulator/Payload/Jarvis.app
codesign --force -s - out/iphoneos/Payload/Jarvis.app
file out/iphoneos/Payload/Jarvis.app/Jarvis
(cd out/iphoneos && zip -qr ../Jarvis-iPhone.ipa Payload)
