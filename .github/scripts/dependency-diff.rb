# frozen_string_literal: true

# Run before pnpm install. Read packages, not peer-specific snapshots.
require 'json'
require 'yaml'

def packages(path)
  lock = YAML.safe_load(File.read(path))
  entries = lock.fetch('packages')
  unless lock.fetch('lockfileVersion') == '9.0' && entries.is_a?(Hash)
    raise "Unsupported pnpm lockfile: #{path}"
  end
  entries.keys.sort
end

if __FILE__ == $PROGRAM_NAME
  before = packages(ARGV.fetch(0))
  after = packages(ARGV.fetch(1))
  added = after - before
  removed = before - after
  File.write(ARGV.fetch(2), JSON.generate(added))

  summary = <<~MARKDOWN
    ## npm package versions

    | Before | After | Added | Removed | Net |
    |---:|---:|---:|---:|---:|
    | #{before.size} | #{after.size} | #{added.size} | #{removed.size} | #{format('%+d', after.size - before.size)} |

    Includes direct, transitive and platform-specific packages. A version change counts as one removal and one addition.
  MARKDOWN
  puts summary
  File.open(ENV['GITHUB_STEP_SUMMARY'], 'a') { |f| f.puts summary } if ENV['GITHUB_STEP_SUMMARY']
end
