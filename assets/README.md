# Assets

- `ios/App/App/AppIcon.icon` is the iOS icon. Open it in Icon Composer. Xcode makes the dark, clear and tinted icons, and the flat icons for iOS 18 and earlier, from this file.
- `icon.png` is the watchOS and Android legacy icon. It is the dark icon, because these platforms have only one icon.
- `icon-foreground.png` and `icon-background.png` are the Android adaptive icon layers. The Android themed icon is the same shape in white.
- `splash_icon.png` in `drawable-xxxhdpi` and `drawable-night-xxxhdpi` is the Android 12+ launch screen icon.
- `splash.png` and `splash-dark.png` are the light and dark launch screens. Keep them at 2400 px or less. iOS shows a black launch screen for an image of more than 25 MB in memory.
- `header-light.png` and `header-dark.png` are the images in the main README.

Do not run `@capacitor/assets` on these files. It replaces the iOS icon, it does not make the monochrome icon, it adds an inset to the Android layers, and it reformats `AndroidManifest.xml` and `project.pbxproj`.

When the art changes, write each platform file at its present size. The Android adaptive layers are 108dp, and the legacy icons are 48dp.
