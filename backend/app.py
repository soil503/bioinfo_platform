import os
import subprocess
import uuid
from flask import Flask, request, jsonify
from flask_cors import CORS

app = Flask(__name__)
CORS(app)  # 课程演示允许跨域，生产环境应限制来源

UPLOAD_DIR = os.path.join(os.path.dirname(__file__), 'uploads')
os.makedirs(UPLOAD_DIR, exist_ok=True)

# ===== 修改为你的 BLAST+ 安装路径（Windows 示例） =====
# Linux/macOS 如果已加入 PATH，直接写 'makeblastdb' / 'blastp' 即可
MAKEBLASTDB = "/usr/bin/makeblastdb"
BLASTP = "/usr/bin/blastp"

ALLOWED_EXT = {'.fasta', '.fa', '.faa', '.txt'}


def allowed_file(filename):
    return os.path.splitext(filename)[1].lower() in ALLOWED_EXT


@app.route('/api/blast', methods=['POST'])
def run_blast():
    # 1. 校验文件
    if 'query' not in request.files or 'subject' not in request.files:
        return jsonify({'error': '请同时上传查询序列和参考库 FASTA'}), 400

    query_file = request.files['query']
    subject_file = request.files['subject']

    if not query_file.filename or not subject_file.filename:
        return jsonify({'error': '文件名无效'}), 400
    if not (allowed_file(query_file.filename) and allowed_file(subject_file.filename)):
        return jsonify({'error': '仅支持 FASTA 格式（.fasta/.fa/.faa/.txt）'}), 400

    # 2. 参数
    evalue = request.form.get('evalue', '1e-5')
    word_size = request.form.get('word_size', '3')
    max_targets = request.form.get('max_target_seqs', '50')
    seg_filter = request.form.get('seg', 'yes')  # yes / no

    # 3. 保存文件（随机文件名防冲突）
    job_id = uuid.uuid4().hex[:12]
    query_path = os.path.join(UPLOAD_DIR, f'{job_id}_query.fasta')
    subject_path = os.path.join(UPLOAD_DIR, f'{job_id}_subject.fasta')
    db_path = os.path.join(UPLOAD_DIR, f'{job_id}_db')
    out_path = os.path.join(UPLOAD_DIR, f'{job_id}_result.tsv')

    query_file.save(query_path)
    subject_file.save(subject_path)

    try:
        # 4. makeblastdb 建库
        db_cmd = [
            MAKEBLASTDB,
            '-in', subject_path,
            '-dbtype', 'prot',
            '-out', db_path,
            '-parse_seqids'
        ]
        db_proc = subprocess.run(
            db_cmd, capture_output=True, text=True, timeout=120
        )
        if db_proc.returncode != 0:
            return jsonify({
                'error': '建库失败，请确认 BLAST+ 路径正确且参考序列为蛋白 FASTA',
                'detail': db_proc.stderr[-500:]
            }), 500

        # 5. blastp 比对
        blast_cmd = [
            BLASTP,
            '-query', query_path,
            '-db', db_path,
            '-out', out_path,
            '-evalue', str(evalue),
            '-word_size', str(word_size),
            '-max_target_seqs', str(max_targets),
            '-outfmt', '6 qseqid sseqid pident length mismatch gapopen qstart qend sstart send evalue bitscore',
            '-num_threads', '7'
        ]
        if seg_filter == 'no':
            blast_cmd.append('-seg')
            blast_cmd.append('no')

        blast_proc = subprocess.run(
            blast_cmd, capture_output=True, text=True, timeout=300
        )
        if blast_proc.returncode != 0:
            return jsonify({
                'error': 'BLAST 比对失败',
                'detail': blast_proc.stderr[-500:]
            }), 500

        # 6. 解析 tabular 结果
        hits = []
        if os.path.exists(out_path):
            with open(out_path, 'r', encoding='utf-8') as f:
                for line in f:
                    line = line.strip()
                    if not line:
                        continue
                    cols = line.split('\t')
                    if len(cols) >= 12:
                        hits.append({
                            'qseqid': cols[0],
                            'sseqid': cols[1],
                            'pident': cols[2],
                            'length': cols[3],
                            'evalue': cols[10],
                            'bitscore': cols[11]
                        })

        # 7. 统计同源性概况
        summary = {
            'total_hits': len(hits),
            'unique_query': len(set(h['qseqid'] for h in hits)),
            'unique_subject': len(set(h['sseqid'] for h in hits)),
            'best_hit': hits[0] if hits else None
        }

        return jsonify({
            'job_id': job_id,
            'summary': summary,
            'hits': hits[:200]  # 限制返回条数，避免页面卡顿
        })

    except subprocess.TimeoutExpired:
        return jsonify({'error': '分析超时，请减小输入文件或提高 max_target_seqs 限制'}), 504
    except FileNotFoundError as e:
        return jsonify({
            'error': '找不到 BLAST+ 可执行文件',
            'detail': f'请检查 app.py 中的 MAKEBLASTDB 和 BLASTP 路径。{str(e)}'
        }), 500
    except Exception as e:
        return jsonify({'error': '服务器内部错误', 'detail': str(e)[-500:]}), 500
    finally:
        # 清理中间文件（保留结果可选）
        for p in [query_path, subject_path]:
            if os.path.exists(p):
                os.remove(p)


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5000, debug=True)