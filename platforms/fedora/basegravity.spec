# Cargo has already stripped the release binary.
%global debug_package %{nil}
%global app_id studio.basegravity.desktop

Name:           basegravity
Version:        %{desktop_version}
Release:        1%{?dist}
Summary:        Interactive 3D character animation workspace
License:        Apache-2.0 AND MIT AND ISC
URL:            https://github.com/billow-css/BaseGravity
ExclusiveArch:  x86_64
Source0:        BaseGravity
Source1:        %{app_id}.desktop
Source2:        Gravity.png
BuildRequires:  desktop-file-utils
Requires:       xdg-utils
Requires:       ca-certificates
Requires:       hicolor-icon-theme

%description
BaseGravity Desktop embeds the BaseGravity workspace and physics engine.
Import your own models and motions to pose, animate and interact with characters.

%install
install -Dpm755 "%{SOURCE0}" "%{buildroot}%{_bindir}/%{name}"
install -Dpm644 "%{SOURCE1}" "%{buildroot}%{_datadir}/applications/%{app_id}.desktop"
install -Dpm644 "%{SOURCE2}" "%{buildroot}%{_datadir}/icons/hicolor/512x512/apps/%{app_id}.png"
install -d "%{buildroot}%{_licensedir}/%{name}"
install -pm644 "%{_sourcedir}/licenses/"* "%{buildroot}%{_licensedir}/%{name}/"

%check
desktop-file-validate "%{buildroot}%{_datadir}/applications/%{app_id}.desktop"

%files
%{_bindir}/%{name}
%{_datadir}/applications/%{app_id}.desktop
%{_datadir}/icons/hicolor/512x512/apps/%{app_id}.png
%license %{_licensedir}/%{name}
