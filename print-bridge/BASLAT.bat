@echo off
chcp 65001 >nul
title Müptela Yazıcı Köprüsü
cd /d "%~dp0"
if not exist node_modules (
  echo Ilk kurulum yapiliyor, lutfen bekleyin...
  call npm install --omit=dev
)
:dongu
node bridge.js
echo.
echo Kopru durdu. 10 saniye sonra yeniden baslatiliyor... (kapatmak icin pencereyi kapatin)
timeout /t 10 >nul
goto dongu
