# frozen_string_literal: true

require "json"
require "fileutils"

# Emits the local perchance-style generator engine assets and the vault's
# own generator definitions as static files (design 008, issue #134).
#
# Only the allowlisted public directory systems/generators/** is scanned:
# hidden and underscore-prefixed segments are skipped, symlinks are rejected,
# and File.realpath containment under the allowlisted directory is asserted,
# so a symlink into _gm-materials/ can never be emitted. {import:...} lines
# are resolved at build time into per-generator JSON written with
# JSON.generate (never string interpolation).
module OudeMechanismen
  module GeneratorEmitter
    GENERATORS_DIR = "systems/generators"
    ASSETS_DIR = "assets/oude"
    NAME_PATTERN = /\A[A-Za-z0-9][A-Za-z0-9_-]{0,63}\z/
    IMPORT_PATTERN = /\A\{import:([^}]+)\}\z/
    SAFE_IMPORT_PATTERN = /\A[A-Za-z0-9][A-Za-z0-9_.\-\/]*\z/
    HEADER_PATTERN = /\A[A-Za-z0-9_][A-Za-z0-9_.\-]*\z/
    MAX_IMPORT_DEPTH = 64
    MAX_NAME_CHARS = 200 # list-header length cap, matching the JS engine

    module_function

    # Truncates build-log interpolations (log noise only, never shipped assets).
    def truncate(text, max = 200)
      text = text.to_s
      text.length > max ? "#{text[0, max]}… (#{text.length} chars total)" : text
    end


    def engine_root
      spec = Gem.loaded_specs["oude-mechanismen"]
      return spec.full_gem_path if spec

      File.expand_path("../..", __dir__)
    end

    def emit(site)
      emit_engine_assets(site)
      emit_generators(site)
    end

    # Ship the gem's js/*.mjs as /assets/oude/*.js (Pages serves .js with a
    # JavaScript MIME type, which module scripts require).
    def emit_engine_assets(site)
      js_dir = File.join(engine_root, "js")
      return unless File.directory?(js_dir)

      Dir.glob(File.join(js_dir, "*.mjs")).sort.each do |path|
        dest_name = "#{File.basename(path, ".mjs")}.js"
        site.static_files << GemAssetFile.new(site, path, dest_name)
      end
    end

    # Emit one JSON document per systems/generators/<name>_{lhs,rhs}.md pair.
    def emit_generators(site)
      files = scan_generator_files(site.source)
      lhs_by_name = {}
      files.each do |path|
        base = File.basename(path)
        next unless base.end_with?("_lhs.md")

        name = base.delete_suffix("_lhs.md")
        unless NAME_PATTERN.match?(name)
          Jekyll.logger.warn "generator_emitter:", "skipping #{base}: generator names must match #{NAME_PATTERN}"
          next
        end
        if lhs_by_name.key?(name)
          Jekyll.logger.warn "generator_emitter:", "duplicate generator name #{name} (#{lhs_by_name[name]} and #{path}); keeping the first"
          next
        end
        lhs_by_name[name] = path
      end
      lhs_by_name.each do |name, lhs_path|
        rhs_path = File.join(File.dirname(lhs_path), "#{name}_rhs.md")
        rhs = safe_read(site.source, rhs_path)
        if rhs.nil?
          Jekyll.logger.warn "generator_emitter:", "skipping #{name}: missing or unsafe #{name}_rhs.md"
          next
        end
        lhs = safe_read(site.source, lhs_path)
        if lhs.nil?
          Jekyll.logger.warn "generator_emitter:", "skipping #{name}: #{File.basename(lhs_path)} became unreadable after the scan"
          next
        end
        begin
          merged = render_blocks(resolve_blocks(parse_blocks(lhs), site.source, [File.realpath(lhs_path)], nil))
          content = JSON.generate({ "name" => name, "lhs" => merged, "rhs" => rhs })
        rescue StandardError => e
          Jekyll.logger.error "generator_emitter:", "failed to emit generator #{name}: #{e.message}"
          next
        end
        site.static_files << EmittedJsonFile.new(site, name, content)
      end
    end

    # The allowlist root, but only when no component of the allowlist path is
    # a symlink: the root itself must not be a symlink, and its realpath must
    # equal the expectation computed from the realpath of the vault source.
    # Returns nil (nothing may be emitted) otherwise. This is the single
    # realpath-root helper used by the scan, safe_read, and import resolution.
    def allowlist_root(source)
      root = File.join(source, GENERATORS_DIR)
      return nil unless File.directory?(root)
      return nil if File.symlink?(root)

      real_root = File.realpath(root)
      return nil unless real_root == File.join(File.realpath(source), GENERATORS_DIR)

      real_root
    rescue StandardError
      nil
    end

    # Allowlisted scan of systems/generators/**: no hidden or
    # underscore-prefixed segments, no symlinks, realpath containment.
    # A symlinked allowlist root rejects the whole scan (nothing is emitted).
    def scan_generator_files(source)
      if allowlist_root(source).nil?
        Jekyll.logger.error "generator_emitter:", "#{GENERATORS_DIR} is missing, not a directory, or reached through a symlink; no generators will be emitted"
        return []
      end

      root = File.join(source, GENERATORS_DIR)
      files = []
      Dir.glob(File.join(root, "**", "*"), File::FNM_DOTMATCH).sort.each do |path|
        rel = path.delete_prefix("#{root}/")
        next if rel.split("/").any? { |seg| seg.start_with?(".", "_") }
        next unless File.file?(path)
        next if safe_read(source, path).nil?

        files << path
      end
      files
    end

    # Returns the file content only when the path is a regular, non-symlink
    # file whose realpath stays inside the allowlisted generators directory.
    def safe_read(source, path)
      real_root = allowlist_root(source)
      return nil if real_root.nil?
      return nil if File.symlink?(path)
      return nil unless File.file?(path)

      real = File.realpath(path)
      return nil unless real.start_with?("#{real_root}/")

      File.read(real, encoding: "utf-8")
    rescue StandardError
      nil
    end

    def safe_import_spec?(spec)
      return false if spec.nil? || spec.empty? || spec.length > 200
      return false if spec.include?("\\") || spec.include?("..") || spec.start_with?("/")
      return false unless SAFE_IMPORT_PATTERN.match?(spec)

      spec.split("/").all? { |seg| !seg.empty? && seg != "." && seg != ".." && !seg.start_with?(".", "_") }
    end

    def resolve_import_target(spec, source)
      real_root = allowlist_root(source)
      raise "cannot resolve {import:#{spec}}: #{GENERATORS_DIR} is unavailable" if real_root.nil?

      ["#{spec}_lhs.md", "#{spec}.md"].each do |rel|
        candidate = File.join(real_root, rel)
        content = safe_read(source, candidate)
        return [File.realpath(candidate), content] if content
      end
      raise "cannot resolve {import:#{spec}} under #{GENERATORS_DIR}"
    end

    # Parses LHS list-definition text into blocks, failing closed like the JS
    # engine's parser: tabs are rejected, indented lines must follow a list
    # header, and headers must match the engine's header pattern.
    def parse_blocks(text)
      blocks = []
      current = nil
      text.each_line do |line|
        next if line.strip.empty?

        if line.include?("\t")
          raise "tab indentation is not allowed in generator list definitions"
        end
        if line.start_with?(" ")
          raise "indented line before any list header" unless current

          current[:lines] << line
          next
        end
        import = line.chomp.match(IMPORT_PATTERN)
        if import
          blocks << { import: import[1].strip }
          current = nil
        else
          header = line.chomp
          raise "unrecognised list header #{truncate(header.inspect)}" unless HEADER_PATTERN.match?(header)
          raise "list header too long: #{header.length} chars (limit #{MAX_NAME_CHARS})" if header.length > MAX_NAME_CHARS

          current = { header: header, lines: [] }
          blocks << current
        end
      end
      blocks
    end

    # Resolves {import:...} directives recursively. Like the JS engine, each
    # imported file's own lists are merged under that import's namespace
    # prefix ("spec.listname", "/" becomes "_"); lists pulled in by a nested
    # import keep their own importer's prefix.
    def resolve_blocks(blocks, source, seen, namespace)
      # Depth cap: a pathologically deep {import:...} chain raises a normal
      # StandardError (caught and logged per generator) instead of a
      # SystemStackError that would crash the build untyped.
      raise "import chain deeper than #{MAX_IMPORT_DEPTH} levels (reached #{seen.last})" if seen.length > MAX_IMPORT_DEPTH

      resolved = []
      blocks.each do |block|
        if block[:import]
          spec = block[:import]
          raise "unsafe import path {import:#{spec}}" unless safe_import_spec?(spec)

          target, imported = resolve_import_target(spec, source)
          if seen.include?(target)
            raise "circular import detected: #{truncate([*seen, target].join(" -> "))}"
          end

          resolved.concat(resolve_blocks(parse_blocks(imported), source, seen + [target], spec.tr("/", "_")))
        else
          block[:header] = "#{namespace}.#{block[:header]}" if namespace
          resolved << block
        end
      end
      resolved
    end

    def render_blocks(blocks)
      blocks.map { |block| "#{block[:header]}\n#{block[:lines].join}" }.join
    end
  end
end

if defined?(Jekyll) && defined?(Jekyll::StaticFile) && defined?(Jekyll::Generator)
  module OudeMechanismen
    module GeneratorEmitter
      # A StaticFile whose source lives in the gem but whose destination is
      # forced under /assets/oude/.
      class GemAssetFile < Jekyll::StaticFile
        def initialize(site, source_path, dest_name)
          super(site, File.dirname(source_path), ASSETS_DIR, dest_name)
          @source_path = source_path
        end

        def path
          @source_path
        end
      end

      # A StaticFile written from in-memory content (generator JSON), so the
      # cleaner keeps the emitted asset exactly like any other static file.
      class EmittedJsonFile < Jekyll::StaticFile
        def initialize(site, name, content)
          super(site, site.source, "#{ASSETS_DIR}/generators", "#{name}.json")
          @content = content
        end

        def modified?
          true
        end

        def write(dest)
          dest_path = destination(dest)
          FileUtils.mkdir_p(File.dirname(dest_path))
          File.write(dest_path, @content)
          true
        end
      end
    end
  end

  module Jekyll
    class GeneratorEmitter < Generator
      safe true
      priority :low

      def generate(site)
        OudeMechanismen::GeneratorEmitter.emit(site)
      end
    end
  end
end
