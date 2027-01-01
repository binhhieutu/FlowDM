; Register only FlowDM's own scheme, leaving other registered handlers alone.
!macro customInstall
  ReadRegStr $R0 HKCU "Software\Classes\flowdm\shell\open\command" ""
  StrCmp $R0 "" 0 flowdm_uri_end
  WriteRegStr HKCU "Software\Classes\flowdm" "" "URL:FlowDM"
  WriteRegStr HKCU "Software\Classes\flowdm" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\flowdm\shell\open\command" "" '"$INSTDIR\FlowDM.exe" -- "%1"'
  flowdm_uri_end:
!macroend
!macro customUnInstall
  ReadRegStr $R0 HKCU "Software\Classes\flowdm\shell\open\command" ""
  StrCmp $R0 '"$INSTDIR\FlowDM.exe" -- "%1"' 0 flowdm_uri_done
  DeleteRegKey HKCU "Software\Classes\flowdm\shell\open\command"
  DeleteRegKey /ifempty HKCU "Software\Classes\flowdm\shell\open"
  DeleteRegKey /ifempty HKCU "Software\Classes\flowdm\shell"
  DeleteRegValue HKCU "Software\Classes\flowdm" "URL Protocol"
  DeleteRegValue HKCU "Software\Classes\flowdm" ""
  DeleteRegKey /ifempty HKCU "Software\Classes\flowdm"
  flowdm_uri_done:
!macroend
