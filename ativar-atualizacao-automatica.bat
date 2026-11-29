@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  ==== Atualizacao automatica do Robo de Ofertas ====
echo.
schtasks /Create /F /TN "Robo de Ofertas - atualizar" /SC DAILY /ST 04:00 /TR "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%~dp0windows\atualizar-windows.ps1\"" >nul
if errorlevel 1 (
  echo  [!] Nao consegui criar a tarefa. Tire um print e mande para o Claude.
  pause
  exit /b 1
)
echo  Pronto! Todo dia as 04:00 o robo confere o GitHub e se atualiza sozinho
echo  (o computador precisa estar ligado e o Docker Desktop aberto).
echo.
echo  Verificando agora se ja existe versao nova...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\atualizar-windows.ps1"
echo.
echo  Historico das atualizacoes: %USERPROFILE%\robo-ofertas-atualizacao.log
type "%USERPROFILE%\robo-ofertas-atualizacao.log" 2>nul | more +0
echo.
echo  Para desligar: rode desativar-atualizacao-automatica.bat
pause
