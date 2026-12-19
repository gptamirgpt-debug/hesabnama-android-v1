@echo off
setlocal
cd /d "%~dp0"
node --version
if errorlevel 1 goto failed
node -e "const v=Number(process.versions.node.split('.')[0]); if(v<24){console.error('Capacitor 9 requires Node.js 24 or newer. Install Node.js 24+ and try again.');process.exit(1)}"
if errorlevel 1 goto failed
npm install --no-audit --no-fund
if errorlevel 1 goto failed
npm run check
if errorlevel 1 goto failed
if not exist "android\gradlew.bat" (
  npx cap add android
  if errorlevel 1 goto failed
)
npx cap sync android
if errorlevel 1 goto failed
node scripts\copy-android-res.mjs
if errorlevel 1 goto failed
cd android
gradlew.bat assembleDebug
if errorlevel 1 goto failed
echo.
echo APK created at android\app\build\outputs\apk\debug\app-debug.apk
pause
exit /b 0
:failed
echo Build failed. Read the error shown above and check README_FA.md.
pause
exit /b 1
