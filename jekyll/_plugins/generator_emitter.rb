# frozen_string_literal: true

require "json"
require "fileutils"
require "set"

# Emits the local perchance-style generator engine assets and the vault's
# own generator definitions as static files (design 008, issue #134).
#
# Only the allowlisted public directory systems/generators/** is scanned:
# hidden and underscore-prefixed segments are skipped, symlinks (at root,
# intermediate, or leaf level) are rejected, and File.realpath containment
# under the allowlisted directory is asserted, so a symlink into
# _gm-materials/ can never be emitted. {import:...} dependencies are bundled
# at build time into each generator's JSON via JSON.generate (never string
# interpolation).
module OudeMechanismen
  module GeneratorEmitter
    GENERATORS_DIR = "systems/generators"
    ASSETS_DIR = "assets/oude"
    NAME_PATTERN = /\A[A-Za-z0-9][A-Za-z0-9_-]{0,63}\z/
    IMPORT_PATTERN = /\A\{import:([^}]+)\}\z/
    SAFE_IMPORT_PATTERN = /\A[A-Za-z0-9][A-Za-z0-9_.\-\/]*\z/
    MAX_IMPORT_DEPTH = 64

    module_function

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
      real_root = allowlist_root(site.source)
      files = scan_generator_files(site.source, real_root)
      return if files.empty?

      lhs_by_name = {}
      files.each do |path|
        base = File.basename(path)
        next unless base.end_with?("_lhs.md")

        name = base.delete_suffix("_lhs.md")
        unless NAME_PATTERN.match?(name)
          Jekyll.logger.warn "generator_emitter:", "skipping #{base}: generator names must match ^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$"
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
        rhs = safe_read(site.source, rhs_path, real_root)
        if rhs.nil?
          Jekyll.logger.warn "generator_emitter:", "skipping #{name}: missing or unsafe #{name}_rhs.md"
          next
        end
        lhs = safe_read(site.source, lhs_path, real_root)
        if lhs.nil?
          Jekyll.logger.warn "generator_emitter:", "skipping #{name}: #{File.basename(lhs_path)} became unreadable after the scan"
          next
        end
        begin
          imports = collect_imports(lhs, site.source, [File.realpath(lhs_path)], Set.new, {}, real_root)
          content = JSON.generate({ "name" => name, "lhs" => lhs, "rhs" => rhs, "imports" => imports })
        rescue StandardError => e
          Jekyll.logger.error "generator_emitter:", "failed to emit generator #{name}: #{e.message}"
          next
        end
        site.static_files << EmittedJsonFile.new(site, name, content)
      end
    end

    # Returns the realpath of systems/generators when it exists and no component
    # of the allowlist path is a symlink. Returns nil otherwise.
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
    # An absent systems/generators directory is a quiet no-op; a symlinked or
    # non-directory root logs an error and emits nothing.
    def scan_generator_files(source, real_root = allowlist_root(source))
      root = File.join(source, GENERATORS_DIR)
      return [] if !File.exist?(root) && !File.symlink?(root)

      if real_root.nil?
        Jekyll.logger.error "generator_emitter:", "#{GENERATORS_DIR} is not a directory or is reached through a symlink; no generators will be emitted"
        return []
      end

      files = []
      Dir.glob(File.join(root, "**", "*"), File::FNM_DOTMATCH).sort.each do |path|
        rel = path.delete_prefix("#{root}/")
        next if rel.split("/").any? { |seg| seg.start_with?(".", "_") }
        next unless safe_path?(source, real_root, path)

        files << path
      end
      files
    end

    # Verifies path is a regular file with no symlink at the leaf or any
    # intermediate directory inside systems/generators, and realpath containment holds.
    def safe_path?(source, real_root, path)
      return false if real_root.nil?
      return false if File.symlink?(path) || !File.file?(path)

      real = File.realpath(path)
      return false unless real.start_with?("#{real_root}/")

      root = File.join(source, GENERATORS_DIR)
      rel = if path.start_with?("#{real_root}/")
              path.delete_prefix("#{real_root}/")
            elsif path.start_with?("#{root}/")
              path.delete_prefix("#{root}/")
            else
              return false
            end
      cursor = real_root
      rel.split("/").each do |seg|
        return false if seg.empty? || seg.start_with?(".", "_")

        cursor = File.join(cursor, seg)
        return false if File.symlink?(cursor)
      end
      true
    rescue StandardError
      false
    end

    # Returns the file content only when safe_path? holds.
    def safe_read(source, path, real_root = allowlist_root(source))
      return nil unless safe_path?(source, real_root, path)

      File.read(File.realpath(path), encoding: "utf-8")
    rescue StandardError
      nil
    end

    def safe_import_spec?(spec)
      return false if spec.nil? || spec.empty? || spec.length > 200
      return false if spec.include?("..")
      return false unless SAFE_IMPORT_PATTERN.match?(spec)

      spec.split("/").all? { |seg| !seg.empty? && !seg.start_with?(".", "_") }
    end

    def resolve_import_target(spec, source, real_root = allowlist_root(source))
      raise "cannot resolve {import:#{spec}}: #{GENERATORS_DIR} is unavailable" if real_root.nil?

      ["#{spec}_lhs.md", "#{spec}.md"].each do |rel|
        candidate = File.join(real_root, rel)
        content = safe_read(source, candidate, real_root)
        return [File.realpath(candidate), content] if content
      end
      raise "cannot resolve {import:#{spec}} under #{GENERATORS_DIR}"
    end

    # Collects transitive {import:...} files into imports_map keyed by spec,
    # validating paths, enforcing MAX_IMPORT_DEPTH and cycle detection on seen,
    # and deduplicating diamond imports via visited.
    def collect_imports(text, source, seen, visited = Set.new, imports_map = {}, real_root = allowlist_root(source))
      raise "import chain deeper than #{MAX_IMPORT_DEPTH} levels (reached #{seen.last})" if seen.length > MAX_IMPORT_DEPTH

      text.each_line do |line|
        next if line.include?("\t") || line.start_with?(" ")

        import = line.chomp.match(IMPORT_PATTERN)
        next unless import

        spec = import[1].strip
        raise "unsafe import path {import:#{spec}}" unless safe_import_spec?(spec)

        target, imported = resolve_import_target(spec, source, real_root)
        raise "circular import detected: #{[*seen, target].join(" -> ")}" if seen.include?(target)
        next if visited.include?(spec)

        visited.add(spec)
        imports_map[spec] = imported
        collect_imports(imported, source, seen + [target], visited, imports_map, real_root)
      end
      imports_map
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
