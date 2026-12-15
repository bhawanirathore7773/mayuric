Pod::Spec.new do |s|
  s.name = 'MayuricMedia'
  s.version = '0.1.0'
  s.summary = 'Mayuric native media bridge foundation'
  s.description = 'Native capability diagnostics; media engines are implemented in subsequent phases.'
  s.license = { :type => 'Proprietary' }
  s.author = 'Mayuric'
  s.homepage = 'https://github.com/bhawanirathore7773/mayuric'
  s.platforms = { :ios => '16.4' }
  s.source = { :git => 'https://github.com/bhawanirathore7773/mayuric.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,mm,swift}'
  s.swift_version = '5.9'
end
