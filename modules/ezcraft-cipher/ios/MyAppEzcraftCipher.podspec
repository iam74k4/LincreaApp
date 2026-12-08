# EZCraft の内部の口に送る中身を、ページ（CryptoJS）と同じ形で圧縮・暗号にする、このアプリだけの小さな部品
# （src/platform/ezcraftCipher.ts から使う）
Pod::Spec.new do |s|
  s.name           = 'MyAppEzcraftCipher'
  s.version        = '1.0.0'
  s.summary        = 'Packs request bodies for the EZCraft server the same way its web pages do'
  s.description    = s.summary
  s.license        = 'MIT'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }
end
