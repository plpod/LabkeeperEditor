import { replaceFileReferences } from '../../../viewModel/utils/fileReferences.ts';
import { ProgramService } from '../../../model/service/ProgramService.ts';
import { InMemoryProgramRepository } from '../../../model/repository/ProgramRepository.ts';

const file = (from: string, to: string) => ({
    from,
    to,
    kind: 'file' as const,
});
const folder = (from: string, to: string) => ({
    from,
    to,
    kind: 'folder' as const,
});

describe('GH-347: ссылки на соседние файлы с похожими именами не трогаются', () => {
    // строки таблицы из задачи: ссылка указывала не на переименованный файл
    test.each([
        ['\\input{data.tex}', file('a.tex', 'intro.tex')],
        ['\\includegraphics{mydata.png}', file('data.png', 'plot.png')],
        ['\\includegraphics{old_img/a.png}', folder('img', 'pics')],
        ['\\includegraphics{data.png}', file('a.png', 'img/a.png')],
        ['\\includegraphics{img/a.png}', file('a.png', 'b.png')],
        ['\\input{data.texture}', file('data.tex', 'intro.tex')],
        ['see adata.png', file('data.png', 'plot.png')],
    ])('%s', (text, renamed) => {
        expect(replaceFileReferences(text, renamed)).toBe(text);
    });
});

describe('GH-347: ссылка на сам файл меняется', () => {
    test.each([
        [
            '\\input{data.tex}',
            file('data.tex', 'intro.tex'),
            '\\input{intro.tex}',
        ],
        [
            '\\includegraphics[width=0.5\\linewidth]{a.png}',
            file('a.png', 'img/a.png'),
            '\\includegraphics[width=0.5\\linewidth]{img/a.png}',
        ],
        [
            '![plot](data.png "title")',
            file('data.png', 'plot.png'),
            '![plot](plot.png "title")',
        ],
        [
            '<img src="img/a.png">',
            file('img/a.png', 'img/b.png'),
            '<img src="img/b.png">',
        ],
        [
            "load_csv('t.csv')",
            file('t.csv', 'data/t.csv'),
            "load_csv('data/t.csv')",
        ],
        ['![](./a.png)', file('a.png', 'b.png'), '![](./b.png)'],
        [
            'a.png\n[a.png]\na.png, a.png',
            file('a.png', 'b.png'),
            'b.png\n[b.png]\nb.png, b.png',
        ],
        [
            '\\includegraphics{img/a.png} \\includegraphics{img/sub/c.png}',
            folder('img', 'pics'),
            '\\includegraphics{pics/a.png} \\includegraphics{pics/sub/c.png}',
        ],
        [
            '\\graphicspath{{img/}}',
            folder('img', 'pics'),
            '\\graphicspath{{pics/}}',
        ],
    ])('%s', (text, renamed, expected) => {
        expect(replaceFileReferences(text, renamed)).toBe(expected);
    });

    test('адрес в хранилище этого проекта', () => {
        const url = 'https://files.labkeeper.io/u-1/p-1/a.png';
        expect(
            replaceFileReferences(`![](${url})`, file('a.png', 'b.png'), {
                projectId: 'p-1',
            })
        ).toBe('![](https://files.labkeeper.io/u-1/p-1/b.png)');
        // чужой проект: путь после его id не наш
        expect(
            replaceFileReferences(`![](${url})`, file('a.png', 'b.png'), {
                projectId: 'p-2',
            })
        ).toBe(`![](${url})`);
    });
});

describe('GH-347: ссылки без расширения', () => {
    test.each([
        [
            '\\input{intro}',
            file('intro.tex', 'chapter.tex'),
            '\\input{chapter}',
        ],
        [
            '\\includegraphics[width=3cm]{img/fig}',
            file('img/fig.png', 'img/plot.png'),
            '\\includegraphics[width=3cm]{img/plot}',
        ],
        [
            '\\bibliography{refs, other}',
            file('refs.bib', 'main.bib'),
            '\\bibliography{main, other}',
        ],
        [
            '\\usepackage{mystyle}',
            file('mystyle.sty', 'vuz.sty'),
            '\\usepackage{vuz}',
        ],
    ])('%s меняется', (text, renamed, expected) => {
        expect(replaceFileReferences(text, renamed)).toBe(expected);
    });

    test.each([
        // слово в тексте, а не аргумент команды
        ['see intro for details', file('intro.tex', 'chapter.tex')],
        ['{intro}', file('intro.tex', 'chapter.tex')],
        // расширение поменялось: \input{chapter} искал бы chapter.tex
        ['\\input{intro}', file('intro.tex', 'chapter.txt')],
        // расширение LaTeX сам не дописывает
        ['\\lstinputlisting{code}', file('code.py', 'main.py')],
    ])('%s не трогается', (text, renamed) => {
        expect(replaceFileReferences(text, renamed)).toBe(text);
    });

    test('рядом файл с тем же именем: ссылка неоднозначна и не трогается', () => {
        expect(
            replaceFileReferences(
                '\\includegraphics{fig}',
                file('fig.png', 'plot.png'),
                { otherFilePaths: ['fig.png', 'fig.pdf'] }
            )
        ).toBe('\\includegraphics{fig}');
        expect(
            replaceFileReferences(
                '\\includegraphics{fig}',
                file('fig.png', 'plot.png'),
                { otherFilePaths: ['fig.png', 'img/fig.pdf'] }
            )
        ).toBe('\\includegraphics{plot}');
    });
});

describe('GH-347: история отмены', () => {
    const serviceWith = (text: string) => {
        const service = new ProgramService(new InMemoryProgramRepository());
        service.addSegmentToLastPosition('latex');
        service.changeSegmentTextByPositionIndex(0, text);
        return service;
    };

    test('без ссылок на файл история остаётся', () => {
        const service = serviceWith('\\input{data.tex}');
        const before = service.programRepository.history.length;
        expect(before).toBeGreaterThan(0);

        const changed = service.replaceInSegments((text) =>
            replaceFileReferences(text, file('a.tex', 'b.tex'))
        );

        expect(changed).toBe(false);
        expect(service.programRepository.history).toHaveLength(before);
    });

    test('ссылка поменялась: шаги со старым текстом убраны', () => {
        const service = serviceWith('\\input{a.tex}');

        const changed = service.replaceInSegments((text) =>
            replaceFileReferences(text, file('a.tex', 'b.tex'))
        );

        expect(changed).toBe(true);
        expect(service.getCurrentProgram().segments[0].text).toBe(
            '\\input{b.tex}'
        );
        expect(service.programRepository.history).toHaveLength(0);
        expect(service.programRepository.redoHistory).toHaveLength(0);
    });
});
