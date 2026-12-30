# frozen_string_literal: true

require 'tmpdir'
require_relative 'dependency-diff'

Dir.mktmpdir do |dir|
  before = File.join(dir, 'before.yaml')
  after = File.join(dir, 'after.yaml')
  output = File.join(dir, 'added.json')
  File.write(before, <<~YAML)
    lockfileVersion: '9.0'
    packages:
      foo@1.0.0: {}
      '@scope/lib@2.0.0': {}
    snapshots:
      foo@1.0.0(peer@1.0.0): {}
  YAML
  File.write(after, <<~YAML)
    lockfileVersion: '9.0'
    packages:
      foo@1.0.0: {}
      '@scope/lib@2.1.0': {}
      bar@1.0.0: {}
  YAML
  raise 'Unexpected base count' unless packages(before).size == 2
  script = File.join(__dir__, 'dependency-diff.rb')
  system({ 'GITHUB_STEP_SUMMARY' => nil }, 'ruby', script, before, after, output, exception: true)
  raise 'Unexpected additions' unless JSON.parse(File.read(output)) == ['@scope/lib@2.1.0', 'bar@1.0.0']
end
