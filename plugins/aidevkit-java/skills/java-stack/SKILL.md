---
name: java-stack
description: Use ao editar ou verificar código Java ou Kotlin no projeto (Maven ou Gradle: build, testes, lint).
---

# Java/Kotlin: verificação e armadilhas

## 1. Detectar o ferramental (ler antes de rodar)
- `pom.xml` = Maven; `build.gradle` / `build.gradle.kts` + `settings.gradle*` = Gradle.
- Wrapper do projeto: `mvnw` ou `gradlew` (preferir ao binário global).
- Plugins no manifesto: surefire/failsafe, checkstyle, spotbugs, spotless, detekt, ktlint, jacoco.
- Multi-módulo: ver `<modules>` no `pom.xml` ou `include` no settings do Gradle.
- Regra: usar o que o projeto já usa. Nunca introduzir ferramenta nova sem pedido.

## 2. Comandos de verificação
Prefira o wrapper `rtk`.

```bash
# Maven
rtk mvn -q verify                       # build + testes
rtk mvn test -Dtest=MinhaClasseTest#metodo   # um teste só
rtk mvn checkstyle:check                # lint, se configurado
# Gradle (wrapper)
rtk gradlew build
rtk gradlew test --tests "pkg.MinhaClasseTest.metodo"
rtk gradlew check                       # inclui lint configurado (detekt, spotless...)
```
- Formato: só com plugin configurado (`spotlessApply`, `ktlintFormat`); use `rtk format` se o projeto definir.

## 3. Testes
- Convenção: `src/test/java` (ou `src/test/kotlin`) espelhando `src/main`; sufixo `*Test`.
- Integração: `*IT` (failsafe) ou source set próprio; JUnit 5 com `@Nested`/`@ParameterizedTest`.
- Fixtures em `src/test/resources`; Testcontainers só se já existir no projeto.
- Prove comportamento com teste no projeto, não com script descartável.
- Bug reproduzido: escreva o teste que falha antes do fix.

## 4. Armadilhas (falha silenciosa e tipos)
- `catch` vazio ou só `printStackTrace()`; checked exception engolida ou re-lançada sem causa.
- `Optional.get()` sem `isPresent`; prefira `orElseThrow`/`map`.
- `NullPointerException` por retorno null; em Kotlin, `!!` é NPE adiada.
- `==` em `String`/boxed types em Java; use `equals`.
- Lista mutável exposta por getter; `equals` sem `hashCode`.
- Recurso sem `try-with-resources`; `Thread`/executor sem shutdown.
- Transação/`@Transactional` em chamada interna (self-invocation) não tem efeito.
- Teste que passa por não executar: `-DskipTests`, classe sem sufixo reconhecido.

## 5. Antes de dizer "pronto"
- Build, testes e lint (`rtk mvn verify` ou `rtk gradlew check`) executados.
- Saída na mão; falha pré-existente deve ser dita como tal, não escondida.
